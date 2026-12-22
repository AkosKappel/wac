package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"go.opentelemetry.io/contrib/instrumentation/github.com/gin-gonic/gin/otelgin"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/exporters/prometheus"
	"go.opentelemetry.io/otel/sdk/metric"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/trace"
)

// setupTelemetry registers the global OpenTelemetry providers that the Gin and MongoDB
// instrumentation use. Metrics are collected in memory and cost little. Traces are recorded
// only when OTEL_EXPORTER_OTLP_ENDPOINT names a collector. The returned function sends the
// last spans.
func setupTelemetry(ctx context.Context) (shutdown func(context.Context) error, err error) {
	exporter, err := prometheus.New()
	if err != nil {
		return nil, err
	}
	otel.SetMeterProvider(metric.NewMeterProvider(metric.WithReader(exporter)))

	if os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT") == "" {
		return func(context.Context) error { return nil }, nil
	}
	otel.SetErrorHandler(otel.ErrorHandlerFunc(func(err error) { slog.Warn("telemetry failed", "error", err) }))
	spans, err := otlptracehttp.New(ctx)
	if err != nil {
		return nil, err
	}
	// No propagator is set, so visitors cannot choose trace IDs or sampling with a traceparent header.
	provider := sdktrace.NewTracerProvider(sdktrace.WithBatcher(spans))
	otel.SetTracerProvider(provider)
	return provider.Shutdown, nil
}

// telemetryMiddleware measures and traces requests, except the constant ones of monitors.
func telemetryMiddleware() gin.HandlerFunc {
	return otelgin.Middleware("ambulance-api", otelgin.WithFilter(func(request *http.Request) bool {
		return request.URL.Path != "/api/health" && request.URL.Path != "/metrics"
	}))
}

// metricsHandler serves the metrics in the Prometheus format. nginx proxies only /api, so
// they are not public.
func metricsHandler() gin.HandlerFunc {
	return gin.WrapH(promhttp.Handler())
}

// traceLogHandler adds the ID of the current trace to log lines, which leads from an error
// in the log to its trace.
type traceLogHandler struct{ slog.Handler }

func (this traceLogHandler) Handle(ctx context.Context, record slog.Record) error {
	if span := trace.SpanContextFromContext(ctx); span.HasTraceID() {
		record.AddAttrs(slog.String("trace_id", span.TraceID().String()))
	}
	return this.Handler.Handle(ctx, record)
}
