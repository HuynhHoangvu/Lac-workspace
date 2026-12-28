// Package apperr defines the application error type used across every module.
// Handlers translate an *Error into the JSON envelope; anything else becomes a
// generic 500 so internal detail never leaks to clients (blueprint §25, §41).
package apperr

import (
	"errors"
	"fmt"
	"net/http"
)

type Error struct {
	Code    string         // stable machine code, e.g. "DOCUMENT_NOT_FOUND"
	Message string         // human-readable, safe to show a client
	Status  int            // HTTP status
	Fields  map[string]any // optional per-field validation detail
	cause   error
}

func (e *Error) Error() string {
	if e.cause != nil {
		return fmt.Sprintf("%s: %s: %v", e.Code, e.Message, e.cause)
	}
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

func (e *Error) Unwrap() error { return e.cause }

func (e *Error) WithCause(err error) *Error         { c := *e; c.cause = err; return &c }
func (e *Error) WithFields(f map[string]any) *Error { c := *e; c.Fields = f; return &c }
func (e *Error) WithMessage(msg string) *Error      { c := *e; c.Message = msg; return &c }

func New(status int, code, msg string) *Error {
	return &Error{Code: code, Message: msg, Status: status}
}

// As extracts an *Error, or synthesises an internal one.
func As(err error) *Error {
	var e *Error
	if errors.As(err, &e) {
		return e
	}
	return Internal.WithCause(err)
}

// Common errors reused everywhere.
var (
	Internal     = New(http.StatusInternalServerError, "INTERNAL", "Something went wrong")
	Unauthorized = New(http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required")
	Forbidden    = New(http.StatusForbidden, "FORBIDDEN", "You do not have access to this resource")
	NotFound     = New(http.StatusNotFound, "NOT_FOUND", "Resource not found")
	Conflict     = New(http.StatusConflict, "CONFLICT", "Resource already exists")
	Validation   = New(http.StatusUnprocessableEntity, "VALIDATION", "Validation failed")
	RateLimited  = New(http.StatusTooManyRequests, "RATE_LIMITED", "Too many requests")
	Unavailable  = New(http.StatusServiceUnavailable, "UNAVAILABLE", "Temporarily unavailable, try again")
	BadRequest   = New(http.StatusBadRequest, "BAD_REQUEST", "Malformed request")
)
