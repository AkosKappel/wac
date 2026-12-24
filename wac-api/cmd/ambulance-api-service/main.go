package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/AkosKappel/ambulance/wac-api/api"
	"github.com/AkosKappel/ambulance/wac-api/internal/ambulance_wl"
	"github.com/AkosKappel/ambulance/wac-api/internal/db_service"
	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
)

func main() {
	// JSON lines are easier to filter than free text; the standard log package writes here too
	slog.SetDefault(slog.New(traceLogHandler{slog.NewJSONHandler(os.Stdout, nil)}))
	slog.Info("server started")
	if os.Getenv("AMBULANCE_API_MONGODB_PASSWORD") == "" {
		slog.Error("AMBULANCE_API_MONGODB_PASSWORD is not set")
		os.Exit(1)
	}
	port := os.Getenv("AMBULANCE_API_PORT")
	if port == "" {
		port = "8080"
	}
	environment := os.Getenv("AMBULANCE_API_ENVIRONMENT")
	if !strings.EqualFold(environment, "production") { // case insensitive comparison
		gin.SetMode(gin.DebugMode)
	}
	// before the database services, which take the providers when they connect
	shutdownTelemetry, err := setupTelemetry(context.Background())
	if err != nil {
		slog.Error("telemetry setup failed", "error", err)
		os.Exit(1)
	}
	engine := newEngine()
	engine.GET("/metrics", metricsHandler())

	// The live site is same-origin behind nginx; CORS is only for a UI dev server on another port
	if origins := os.Getenv("AMBULANCE_API_CORS_ORIGINS"); origins != "" {
		engine.Use(cors.New(cors.Config{
			AllowOrigins: strings.Split(origins, ","),
			AllowMethods: []string{"GET", "PUT", "POST", "DELETE", "PATCH"},
			AllowHeaders: []string{"Origin", "Authorization", "Content-Type"},
			MaxAge:       12 * time.Hour,
		}))
	}

	dbService := db_service.NewMongoService[ambulance_wl.DeviceListEntry](db_service.MongoServiceConfig{})
	defer dbService.Disconnect(context.Background())
	departments := db_service.NewMongoService[ambulance_wl.Department](db_service.MongoServiceConfig{
		Collection: "departments",
		KeyField:   "code",
	})
	defer departments.Disconnect(context.Background())

	ambulance_wl.AddRoutes(engine, ambulance_wl.Dependencies{DB: dbService, Departments: departments})
	// /openapi for the course's Kubernetes setup, /api/openapi behind the nginx /api proxy
	engine.GET("/openapi", api.HandleOpenApi)
	engine.GET("/api/openapi", api.HandleOpenApi)
	// HEAD too: uptime monitors such as UptimeRobot check with HEAD, which Gin doesn't map to GET
	health := healthHandler(dbService)
	engine.GET("/api/health", health)
	engine.HEAD("/api/health", health)

	server := &http.Server{
		Addr:              ":" + port,
		Handler:           engine,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	go func() {
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("server failed", "error", err)
			os.Exit(1)
		}
	}()

	// docker stop sends SIGTERM: finish open requests before the deferred Disconnect runs
	stop, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	<-stop.Done()
	slog.Info("shutting down")
	shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelShutdown()
	if err := server.Shutdown(shutdownCtx); err != nil {
		slog.Error("shutdown failed", "error", err)
	}
	if err := shutdownTelemetry(shutdownCtx); err != nil {
		slog.Warn("the last traces were not sent", "error", err)
	}
}

func newEngine() *gin.Engine {
	engine := gin.New()
	// the handlers pass the Gin context to the database: with this it carries the request's
	// span, and a request the client gave up on stops its query
	engine.ContextWithFallback = true
	engine.Use(gin.Recovery(), telemetryMiddleware(), requestLogger())
	return engine
}

type pinger interface {
	Ping(ctx context.Context) error
}

// healthHandler answers 200 when the database is reachable and 503 otherwise.
func healthHandler(db pinger) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		if err := db.Ping(ctx); err != nil {
			slog.WarnContext(ctx, "health check failed", "error", err)
			ctx.JSON(http.StatusServiceUnavailable, gin.H{"status": "unavailable"})
			return
		}
		ctx.JSON(http.StatusOK, gin.H{"status": "ok"})
	}
}

// requestLogger logs one line per request. Query strings and bodies are left out.
func requestLogger() gin.HandlerFunc {
	return func(ctx *gin.Context) {
		start := time.Now()
		ctx.Next()
		// for example a response that could not be written as JSON
		for _, err := range ctx.Errors {
			slog.ErrorContext(ctx, "request failed", "path", ctx.Request.URL.Path, "error", err.Err)
		}
		slog.InfoContext(ctx, "request",
			"method", ctx.Request.Method,
			"path", ctx.Request.URL.Path,
			"status", ctx.Writer.Status(),
			"duration_ms", time.Since(start).Milliseconds(),
		)
	}
}
