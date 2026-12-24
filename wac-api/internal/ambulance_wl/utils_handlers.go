package ambulance_wl

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/AkosKappel/ambulance/wac-api/internal/db_service"
	"github.com/gin-gonic/gin"
)

// Dependencies holds what the handlers need; main creates it once and passes it to AddRoutes.
type Dependencies struct {
	DB          db_service.DbService[DeviceListEntry]
	Departments db_service.DbService[Department]
}

// respondError logs err and answers with a short message; internal details stay in the log.
func respondError(ctx *gin.Context, status int, message string, err error) {
	if err != nil {
		slog.ErrorContext(ctx, message, "method", ctx.Request.Method, "path", ctx.Request.URL.Path, "error", err)
	}
	ctx.JSON(status, gin.H{
		"status":  http.StatusText(status),
		"message": message,
	})
}

// respondDBError answers for a failed database call: 404 with notFound when the document
// does not exist, 502 with failed for anything else.
func respondDBError(ctx *gin.Context, err error, notFound, failed string) {
	if errors.Is(err, db_service.ErrNotFound) {
		respondError(ctx, http.StatusNotFound, notFound, nil)
		return
	}
	respondError(ctx, http.StatusBadGateway, failed, err)
}

// bindBody reads the JSON body into target; it answers with an error and returns false
// when that fails.
func bindBody(ctx *gin.Context, target any) bool {
	if err := ctx.ShouldBindJSON(target); err != nil {
		respondError(ctx, http.StatusBadRequest, "Invalid request body", nil)
		return false
	}
	return true
}

// syncLogDeviceIds fills the device ID of each log entry from its device, so the stored
// copy never goes stale when the device ID changes.
func syncLogDeviceIds(device *DeviceListEntry) {
	for i := range device.LogList {
		device.LogList[i].DeviceId = device.DeviceId
	}
}
