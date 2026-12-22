package ambulance_wl

import (
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/AkosKappel/wac/wac-api/internal/db_service"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

const maxRepairedListed = 100

// findFault returns the fault with the given id, or nil.
func findFault(device *DeviceListEntry, faultId string) *Fault {
	i := slices.IndexFunc(device.Faults, func(fault Fault) bool { return fault.Id == faultId })
	if i < 0 {
		return nil
	}
	return &device.Faults[i]
}

// faultWhere matches a device by one of its faults, which "faults.$" then refers to.
func faultWhere(faultId string, status any) bson.E {
	return bson.E{Key: "faults", Value: bson.D{{Key: "$elemMatch", Value: bson.D{
		{Key: "id", Value: faultId}, {Key: "status", Value: status},
	}}}}
}

// ReportFault - Reports a fault of a device
func (this *implAmbulanceFaultsAPI) ReportFault(ctx *gin.Context) {
	var report FaultReport
	if err := ctx.ShouldBindJSON(&report); err != nil {
		respondError(ctx, http.StatusBadRequest, "Invalid request body", nil)
		return
	}
	if message := validateText(&report.Description, "Description", maxLogTextLength); message != "" {
		respondError(ctx, http.StatusBadRequest, message, nil)
		return
	}
	report.ReportedBy = strings.TrimSpace(report.ReportedBy)
	if utf8.RuneCountInString(report.ReportedBy) > maxPersonLength {
		respondError(ctx, http.StatusBadRequest, fmt.Sprintf("Name can have at most %d characters", maxPersonLength), nil)
		return
	}

	fault := Fault{
		Id:           uuid.NewString(),
		Description:  report.Description,
		OutOfService: report.OutOfService,
		ReportedBy:   report.ReportedBy,
		ReportedAt:   time.Now().UTC(),
		Status:       REPORTED,
	}
	_, err := this.DB.UpdateDocument(ctx, ctx.Param("entryId"),
		bson.D{fewerThan(maxFaults, "faults")},
		bson.D{{Key: "$push", Value: bson.D{{Key: "faults", Value: fault}}}},
	)
	switch err {
	case nil:
		ctx.JSON(http.StatusCreated, fault)
	case db_service.ErrNotFound:
		if _, ok := this.findDevice(ctx); ok {
			respondError(ctx, http.StatusConflict, fmt.Sprintf("A device can have at most %d faults", maxFaults), nil)
		}
	default:
		respondError(ctx, http.StatusBadGateway, "Failed to save the fault in database", err)
	}
}

// AssignFault - Assigns a fault to a technician
func (this *implAmbulanceFaultsAPI) AssignFault(ctx *gin.Context) {
	var assignment FaultAssignment
	if err := ctx.ShouldBindJSON(&assignment); err != nil {
		respondError(ctx, http.StatusBadRequest, "Invalid request body", nil)
		return
	}
	if message := validateText(&assignment.Assignee, "Technician", maxPersonLength); message != "" {
		respondError(ctx, http.StatusBadRequest, message, nil)
		return
	}
	this.changeFault(ctx,
		bson.D{faultWhere(ctx.Param("faultId"), bson.D{{Key: "$ne", Value: REPAIRED}})},
		bson.D{{Key: "$set", Value: bson.D{
			{Key: "faults.$.status", Value: ASSIGNED},
			{Key: "faults.$.assignee", Value: assignment.Assignee},
		}}},
	)
}

// RepairFault - Closes an assigned fault as repaired
func (this *implAmbulanceFaultsAPI) RepairFault(ctx *gin.Context) {
	var repair FaultRepair
	if err := ctx.ShouldBindJSON(&repair); err != nil {
		respondError(ctx, http.StatusBadRequest, "Invalid request body", nil)
		return
	}
	if message := validateText(&repair.Text, "Text", maxLogTextLength); message != "" {
		respondError(ctx, http.StatusBadRequest, message, nil)
		return
	}
	now := time.Now().UTC()
	// one update of one document: a repaired fault always has its log entry, and exactly one
	this.changeFault(ctx,
		bson.D{faultWhere(ctx.Param("faultId"), ASSIGNED), fewerThan(maxLogsPerDevice, "logList")},
		bson.D{
			{Key: "$set", Value: bson.D{
				{Key: "faults.$.status", Value: REPAIRED},
				{Key: "faults.$.repair", Value: repair.Text},
				{Key: "faults.$.repairedAt", Value: now},
			}},
			{Key: "$push", Value: bson.D{{Key: "logList", Value: DeviceLog{
				Id: uuid.NewString(), Text: repair.Text, Type: REPAIR, CreatedAt: now,
			}}}},
		},
	)
}

// changeFault updates the fault from the URL when filter matches and answers with it,
// or explains why it did not match.
func (this *implAmbulanceFaultsAPI) changeFault(ctx *gin.Context, filter, update bson.D) {
	faultId := ctx.Param("faultId")
	device, err := this.DB.UpdateDocument(ctx, ctx.Param("entryId"), filter, update)
	switch err {
	case nil:
		ctx.JSON(http.StatusOK, findFault(device, faultId))
		return
	case db_service.ErrNotFound:
	default:
		respondError(ctx, http.StatusBadGateway, "Failed to update the fault in database", err)
		return
	}

	device, ok := this.findDevice(ctx)
	if !ok {
		return
	}
	switch fault := findFault(device, faultId); {
	case fault == nil:
		respondError(ctx, http.StatusNotFound, "Fault not found", nil)
	case fault.Status == REPAIRED:
		respondError(ctx, http.StatusConflict, "The fault is already repaired", nil)
	case fault.Status == REPORTED:
		respondError(ctx, http.StatusConflict, "The fault must be assigned first", nil)
	default:
		respondError(ctx, http.StatusConflict, fullLogMessage, nil)
	}
}

// GetFaults - Faults of all devices
func (this *implAmbulanceFaultsAPI) GetFaults(ctx *gin.Context) {
	repaired, err := strconv.ParseBool(ctx.DefaultQuery("repaired", "false"))
	if err != nil {
		respondError(ctx, http.StatusBadRequest, "repaired must be true or false", nil)
		return
	}
	items := []FaultItem{}
	if err := this.DB.Aggregate(ctx, faultsPipeline(repaired), &items); err != nil {
		respondError(ctx, http.StatusBadGateway, "Failed to load the faults from database", err)
		return
	}
	ctx.JSON(http.StatusOK, items)
}

// faultsPipeline lists the open or the repaired faults with their devices.
func faultsPipeline(repaired bool) mongo.Pipeline {
	status := bson.D{{Key: "faults.status", Value: bson.D{{Key: "$in", Value: bson.A{REPORTED, ASSIGNED}}}}}
	order := bson.D{{Key: "faults.outOfService", Value: -1}, {Key: "faults.reportedAt", Value: 1}}
	if repaired {
		status = bson.D{{Key: "faults.status", Value: REPAIRED}}
		order = bson.D{{Key: "faults.repairedAt", Value: -1}}
	}
	pipeline := mongo.Pipeline{
		{{Key: "$match", Value: status}},
		{{Key: "$unwind", Value: "$faults"}},
		// again, now for the single faults
		{{Key: "$match", Value: status}},
		{{Key: "$sort", Value: order}},
	}
	if repaired {
		pipeline = append(pipeline, bson.D{{Key: "$limit", Value: maxRepairedListed}})
	}
	return append(pipeline, bson.D{{Key: "$project", Value: bson.D{
		{Key: "_id", Value: 0}, {Key: "entryId", Value: "$id"}, {Key: "name", Value: 1}, {Key: "deviceId", Value: 1},
		{Key: "department", Value: 1}, {Key: "fault", Value: "$faults"},
	}}})
}
