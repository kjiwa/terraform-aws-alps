package alpsbase

import (
	"net/mail"
	"regexp"
)

// The pattern covers the whole address, in any case, as identities compare.
func compileReplyAs(pattern string) *regexp.Regexp {
	return regexp.MustCompile("(?i)^(?:" + pattern + ")$")
}

var replyAs = compileReplyAs(replyAsPattern)

// isReplyAs reports whether address, written bare, is one the account may send from
// without an identity. The mail server decides whether it holds it.
func isReplyAs(address string) bool {
	parsed, err := mail.ParseAddress(address)
	return err == nil && parsed.Name == "" && parsed.Address == address && replyAs.MatchString(address)
}
