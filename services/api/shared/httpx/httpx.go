// Package httpx holds the shared HTTP plumbing: the response envelope
// (blueprint §25), request decoding + validation, and base middleware.
package httpx

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"

	"github.com/getsentry/sentry-go"
	"github.com/go-playground/validator/v10"
	"github.com/lark-platform/api/shared/apperr"
)

var validate = validator.New(validator.WithRequiredStructEnabled())

type envelope struct {
	Data any `json:"data,omitempty"`
	Meta any `json:"meta,omitempty"`
}

type errEnvelope struct {
	Error errBody `json:"error"`
}

type errBody struct {
	Code    string         `json:"code"`
	Message string         `json:"message"`
	Fields  map[string]any `json:"fields,omitempty"`
}

// OK writes a 200 data envelope.
func OK(w http.ResponseWriter, data any) { write(w, http.StatusOK, envelope{Data: data}) }

// Created writes a 201 data envelope.
func Created(w http.ResponseWriter, data any) { write(w, http.StatusCreated, envelope{Data: data}) }

// Page writes a data envelope with pagination meta.
func Page(w http.ResponseWriter, data any, meta any) {
	write(w, http.StatusOK, envelope{Data: data, Meta: meta})
}

// NoContent writes 204.
func NoContent(w http.ResponseWriter) { w.WriteHeader(http.StatusNoContent) }

// Fail writes an error envelope derived from err. Internal causes are logged
// but never serialised to the client.
func Fail(w http.ResponseWriter, r *http.Request, err error) {
	e := apperr.As(err)
	if e.Status >= 500 {
		slog.ErrorContext(r.Context(), "request failed", "err", e.Error(), "path", r.URL.Path)
		sentry.CaptureException(e)
	}
	write(w, e.Status, errEnvelope{Error: errBody{Code: e.Code, Message: e.Message, Fields: e.Fields}})
}

// Decode reads a JSON body into dst and runs struct validation.
func Decode(r *http.Request, dst any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return apperr.BadRequest.WithCause(err)
	}
	if err := validate.Struct(dst); err != nil {
		var ve validator.ValidationErrors
		fields := map[string]any{}
		if errors.As(err, &ve) {
			for _, fe := range ve {
				fields[fe.Field()] = fe.Tag()
			}
		}
		return apperr.Validation.WithFields(fields)
	}
	return nil
}

func write(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}
