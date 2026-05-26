package metadata

import (
	"errors"
	"fmt"
	"strings"
)

const (
	ErrorCodeProviderUnavailable = "metadata_provider_unavailable"
	ErrorCodeProviderBlocked     = "metadata_provider_blocked"
	ErrorCodeProviderRateLimited = "metadata_provider_rate_limited"
	ErrorCodeProviderParseFailed = "metadata_provider_parse_failed"
	ErrorCodeNoMatch             = "metadata_no_match"
)

type CodedError interface {
	error
	Code() string
}

type ProviderError struct {
	Provider string
	CodeName string
	Message  string
	Err      error
}

func (e *ProviderError) Code() string {
	if e == nil || e.CodeName == "" {
		return ErrorCodeProviderUnavailable
	}
	return e.CodeName
}

func (e *ProviderError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Err
}

func (e *ProviderError) ErrorMessage() string {
	if e == nil {
		return ""
	}
	if e.Message != "" {
		return e.Message
	}
	if e.Err != nil {
		return e.Err.Error()
	}
	return e.Code()
}

func (e *ProviderError) Error() string {
	if e == nil {
		return ""
	}
	if e.Provider == "" {
		return e.ErrorMessage()
	}
	return fmt.Sprintf("%s: %s", e.Provider, e.ErrorMessage())
}

func NewProviderError(provider, code, message string, err error) *ProviderError {
	if code == "" {
		code = ErrorCodeProviderUnavailable
	}
	return &ProviderError{
		Provider: provider,
		CodeName: code,
		Message:  message,
		Err:      err,
	}
}

type LookupError struct {
	Kind      string
	Failures  []*ProviderError
	NoMatches []string
}

func (e *LookupError) Code() string {
	if e == nil {
		return ErrorCodeNoMatch
	}
	for _, failure := range e.Failures {
		if failure != nil && failure.Code() != "" {
			return failure.Code()
		}
	}
	return ErrorCodeNoMatch
}

func (e *LookupError) Error() string {
	if e == nil {
		return ""
	}
	if len(e.Failures) == 0 {
		return "no metadata found"
	}
	parts := make([]string, 0, len(e.Failures))
	for _, failure := range e.Failures {
		if failure != nil {
			parts = append(parts, failure.Error())
		}
	}
	return strings.Join(parts, "; ")
}

func NewLookupError(kind string, failures []*ProviderError, noMatches []string) *LookupError {
	return &LookupError{Kind: kind, Failures: failures, NoMatches: noMatches}
}

func MetadataErrorCode(err error, fallback string) string {
	var coded CodedError
	if errors.As(err, &coded) {
		return coded.Code()
	}
	if fallback != "" {
		return fallback
	}
	return ErrorCodeProviderUnavailable
}
