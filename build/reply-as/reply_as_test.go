package alpsbase

import (
	"net/http"
	"net/url"
	"testing"
)

// Upstream's tests expect addresses no identity names to be refused, whatever pattern the
// build was given.
func init() { replyAs = compileReplyAs("") }

// A send from an address the pattern matches goes out from the address alone, never under
// the account's display name. One it does not match, or not written bare, is refused.
func TestHTTP_AMessageFromAReplyAsAddress(t *testing.T) {
	replyAs = compileReplyAs(`[a-z]+\.[a-z0-9]{5}@work\.example`)
	t.Cleanup(func() { replyAs = compileReplyAs("") })

	smtpServer, rec := listenRecorder(t)
	s := newTestServerWithSMTP(t, smtpServer)
	s.login()
	s.expect(s.do("PUT", "/settings", map[string]any{"from": "Ada Lovelace"}), http.StatusOK)
	form := func(from string) url.Values {
		return url.Values{"to": {"charles@remote.test"}, "subject": {"Notes"}, "text": {"See you."}, "from": {from}}
	}

	for _, from := range []string{
		"robin@work.example",
		"seeds.k3x9q@work.example.test",
		"x seeds.k3x9q@work.example",
		"Ada <seeds.k3x9q@work.example>",
	} {
		s.expect(s.do("POST", "/messages", form(from)), http.StatusForbidden)
	}

	for _, from := range []string{"seeds.k3x9q@work.example", "Seeds.K3X9Q@Work.Example"} {
		s.expect(s.do("POST", "/messages", form(from)), http.StatusOK)
		rec.mu.Lock()
		data, envelopeFrom := rec.data, rec.from
		rec.mu.Unlock()
		if got := fromHeader(t, data); got.Name != "" || got.Address != from {
			t.Errorf("sent from %q: From %+v, want the address alone", from, got)
		}
		if envelopeFrom != from {
			t.Errorf("sent from %q: MAIL FROM %q", from, envelopeFrom)
		}
	}
}
