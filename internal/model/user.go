package model

import "github.com/xrxtzz/reader/internal/db"

type User struct {
	ID        string  `json:"id"`
	Username  string  `json:"username"`
	Email     string  `json:"email,omitempty"`
	Password  string  `json:"-"`
	Role      string  `json:"role"`
	CreatedAt db.Time `json:"created_at"`
	UpdatedAt db.Time `json:"updated_at"`
}
