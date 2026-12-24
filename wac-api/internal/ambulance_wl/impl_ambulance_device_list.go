package ambulance_wl

import (
	"fmt"
	"net/http"
	"time"

	"github.com/AkosKappel/ambulance/wac-api/internal/db_service"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"go.mongodb.org/mongo-driver/v2/bson"
)

// CreateDeviceListEntry - Saves new entry into Device list
func (this *implAmbulanceDeviceListAPI) CreateDeviceListEntry(ctx *gin.Context) {

	device := DeviceListEntry{}
	if !bindBody(ctx, &device) {
		return
	}
	if message := validateDevice(&device); message != "" {
		respondError(ctx, http.StatusBadRequest, message, nil)
		return
	}
	if !this.resolveDepartment(ctx, &device) {
		return
	}
	// the list is loaded and sent as a whole, so its size must stay limited
	count, err := this.DB.CountDocuments(ctx, bson.D{})
	if err != nil {
		respondError(ctx, http.StatusBadGateway, "Failed to count devices in database", err)
		return
	}
	if count >= maxDevices {
		respondError(ctx, http.StatusConflict, fmt.Sprintf("The register can have at most %d devices", maxDevices), nil)
		return
	}
	if device.Id == "" {
		device.Id = uuid.New().String()
	}
	// kept by the server: lastServiceAt from service log entries, history and version from
	// updates, faults from the fault endpoints
	device.LastServiceAt = latestService(device.LogList)
	device.History = nil
	device.Version = 1
	device.Faults = nil
	syncLogDeviceIds(&device)

	switch err := this.DB.CreateDocument(ctx, device.Id, &device); err {
	case nil:
		ctx.JSON(http.StatusCreated, device)
	case db_service.ErrConflict:
		respondError(ctx, http.StatusConflict, "Device already exists", nil)
	default:
		respondError(ctx, http.StatusBadGateway, "Failed to create device in database", err)
	}
}

// DeleteDeviceListEntry - Deletes specific entry
func (this *implAmbulanceDeviceListAPI) DeleteDeviceListEntry(ctx *gin.Context) {

	if err := this.DB.DeleteDocument(ctx, ctx.Param("entryId")); err != nil {
		respondDBError(ctx, err, "Device not found", "Failed to delete device from database")
		return
	}
	ctx.AbortWithStatus(http.StatusNoContent)
}

// GetDeviceListEntries - Provides the ambulance Device list
func (this *implAmbulanceDeviceListAPI) GetDeviceListEntries(ctx *gin.Context) {

	devices, err := this.DB.FindDocuments(ctx)
	if err != nil {
		respondError(ctx, http.StatusBadGateway, "Failed to load devices from database", err)
		return
	}
	for _, device := range devices {
		syncLogDeviceIds(device)
	}
	// PureJSON: escaping <, > and & for HTML would make them six times longer
	ctx.PureJSON(http.StatusOK, devices)
}

// GetDeviceListEntry - Provides details about Device list entry
func (this *implAmbulanceDeviceListAPI) GetDeviceListEntry(ctx *gin.Context) {

	device, ok := this.findDevice(ctx)
	if !ok {
		return
	}
	syncLogDeviceIds(device)
	ctx.JSON(http.StatusOK, device)
}

// UpdateDeviceListEntry - Updates specific entry
func (this *implAmbulanceDeviceListAPI) UpdateDeviceListEntry(ctx *gin.Context) {
	deviceId := ctx.Param("entryId")
	device := DeviceListEntry{}
	if !bindBody(ctx, &device) {
		return
	}
	if device.Id != "" && device.Id != deviceId {
		respondError(ctx, http.StatusBadRequest, "Device id in the body does not match the URL", nil)
		return
	}
	// neither is saved here: an id or log entry stored before a validation rule was added
	// must not block the update
	device.Id, device.LogList = "", nil
	if message := validateDevice(&device); message != "" {
		respondError(ctx, http.StatusBadRequest, message, nil)
		return
	}
	if !this.resolveDepartment(ctx, &device) {
		return
	}
	stored, ok := this.findDevice(ctx)
	if !ok {
		return
	}

	if device.Version != stored.Version {
		respondError(ctx, http.StatusConflict, deviceChangedMessage, nil)
		return
	}

	// the log list changes only through the log endpoints, so saving a device that was
	// loaded earlier cannot drop log entries added in the meantime
	update := bson.D{{Key: "$set", Value: bson.D{
		{Key: "name", Value: device.Name},
		{Key: "deviceId", Value: device.DeviceId},
		{Key: "warrantyUntil", Value: device.WarrantyUntil},
		{Key: "price", Value: device.Price},
		{Key: "department", Value: device.Department},
		{Key: "serviceIntervalDays", Value: device.ServiceIntervalDays},
		{Key: "version", Value: stored.Version + 1},
	}}}
	if changes := deviceChanges(stored, &device); len(changes) > 0 {
		record := ChangeRecord{ChangedAt: time.Now().UTC(), Changes: changes}
		// $slice keeps only the newest entries, so the history cannot grow without limit
		update = append(update, bson.E{Key: "$push", Value: bson.D{{Key: "history", Value: bson.D{
			{Key: "$each", Value: []ChangeRecord{record}},
			{Key: "$slice", Value: -maxHistory},
		}}}})
	}
	updated, err := this.DB.UpdateDocument(ctx, deviceId, atVersion(stored.Version), update)
	switch err {
	case nil:
		syncLogDeviceIds(updated)
		ctx.JSON(http.StatusOK, updated)
	case db_service.ErrNotFound:
		// it was there a moment ago: another update (or a delete) came first
		respondError(ctx, http.StatusConflict, deviceChangedMessage, nil)
	default:
		respondError(ctx, http.StatusBadGateway, "Failed to update device in database", err)
	}
}

const deviceChangedMessage = "The device was changed in the meantime"

// atVersion matches a device only while it still has the given version. Devices stored
// before versions were introduced have none, which reads as 0.
func atVersion(version int32) bson.D {
	if version == 0 {
		return bson.D{{Key: "version", Value: nil}}
	}
	return bson.D{{Key: "version", Value: version}}
}

// resolveDepartment replaces the device's department with the stored one, so devices only
// refer to existing departments and carry their current name. It answers with an error and
// returns false when that fails.
// Known limit: the device is saved in a separate step, so a department deleted or renamed in
// between leaves it with a missing department or the old name. A transaction would prevent
// that, but needs MongoDB to run as a replica set.
func (this *implAmbulanceDeviceListAPI) resolveDepartment(ctx *gin.Context, device *DeviceListEntry) bool {
	department, err := this.Departments.FindDocument(ctx, device.Department.Code)
	switch err {
	case nil:
		device.Department = Department{Code: department.Code, Name: department.Name}
		return true
	case db_service.ErrNotFound:
		respondError(ctx, http.StatusBadRequest, "Unknown department", nil)
	default:
		respondError(ctx, http.StatusBadGateway, "Failed to load department from database", err)
	}
	return false
}
