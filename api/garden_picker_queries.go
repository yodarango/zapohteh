package api

import (
	"context"
	"database/sql"

	"zapohteh/internal/garden"
)

type GardenPickerItem = garden.GardenPickerItem

type gardenPickerConn struct {
	DB     *sql.DB
	UserID uint
}

func (u *gardenPickerConn) SearchGarden(ctx context.Context, query, kind string, before int64, limit int) ([]garden.GardenPickerItem, error) {
	return garden.SearchGarden(ctx, u.DB, int64(u.UserID), query, kind, before, limit)
}

func (u *gardenPickerConn) ResolveGarden(ctx context.Context, ids []int64) (map[int64]garden.GardenPickerItem, error) {
	return garden.ResolveGarden(ctx, u.DB, int64(u.UserID), ids)
}
