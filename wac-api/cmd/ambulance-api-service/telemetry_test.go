package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"go.opentelemetry.io/otel"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
)

func TestTelemetry(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "")
	if _, err := setupTelemetry(context.Background()); err != nil {
		t.Fatal(err)
	}
	spans := tracetest.NewSpanRecorder()
	otel.SetTracerProvider(sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(spans)))
	var out bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(traceLogHandler{slog.NewJSONHandler(&out, nil)}))
	t.Cleanup(func() { slog.SetDefault(previous) })

	engine := newEngine()
	engine.GET("/metrics", metricsHandler())
	engine.GET("/api/health", func(ctx *gin.Context) { ctx.Status(http.StatusOK) })
	engine.GET("/api/devices/:id", func(ctx *gin.Context) { ctx.Status(http.StatusOK) })
	get := func(path string) string {
		recorder := httptest.NewRecorder()
		engine.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, path, nil))
		return recorder.Body.String()
	}
	get("/api/health")
	out.Reset()
	get("/api/devices/ct-01")

	if len(spans.Ended()) != 1 {
		t.Fatalf("%d spans, want one for the device and none for the health check", len(spans.Ended()))
	}
	var line map[string]any
	json.Unmarshal(out.Bytes(), &line)
	if want := spans.Ended()[0].SpanContext().TraceID().String(); line["trace_id"] != want {
		t.Errorf("log line has trace_id %v, want %s", line["trace_id"], want)
	}

	metrics := get("/metrics")
	// the route, not the path: one series per endpoint, however many devices there are
	if !strings.Contains(metrics, `http_route="/api/devices/:id"`) || strings.Contains(metrics, "ct-01") {
		t.Errorf("unexpected request metrics:\n%s", metrics)
	}
	if strings.Contains(metrics, `http_route="/api/health"`) {
		t.Error("health checks are measured")
	}
}
