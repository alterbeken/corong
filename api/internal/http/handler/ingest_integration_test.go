//go:build integration

package handler

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/ingest"
)

func ingestBody(externalIDs ...string) map[string]any {
	leads := []map[string]any{}
	for _, id := range externalIDs {
		leads = append(leads, map[string]any{"external_id": id, "contact_name": "Wahyu Prasetyo", "source": "website"})
	}
	return map[string]any{"leads": leads}
}

func (a *testAPI) ingest(key, idempotencyKey string, body any, opts ...requestOption) *httptest.ResponseRecorder {
	a.t.Helper()
	opts = append(opts, withAccess(key), func(r *http.Request) { r.Header.Set("Idempotency-Key", idempotencyKey) })
	return a.do(http.MethodPost, ingestPath, body, opts...)
}

func TestPostgresIngestReplay(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	key := a.newKey(s.access, false).key

	first := a.ingest(key, "satu", ingestBody("WEB-1", "WEB-2"))
	body := a.must(http.StatusOK, first)
	assert.EqualValues(t, 2, body["created"])
	assert.Empty(t, first.Header().Get("Idempotency-Replayed"))

	again := a.ingest(key, "satu", ingestBody("WEB-1", "WEB-2"))
	assert.Equal(t, first.Body.String(), again.Body.String(), "a retry gets the same answer")
	assert.Equal(t, "true", again.Header().Get("Idempotency-Replayed"))

	assert.Equal(t, http.StatusConflict, a.ingest(key, "satu", ingestBody("WEB-3")).Code, "same key, other body")

	overlap := a.must(http.StatusOK, a.ingest(key, "dua", ingestBody("WEB-2", "WEB-3", "WEB-3")))
	assert.EqualValues(t, 1, overlap["created"])
	assert.EqualValues(t, 2, overlap["duplicates"])
	assert.Equal(t, map[string]any{"status": "duplicate"}, overlap["leads"].([]any)[0])

	t.Run("ten retries at once", func(t *testing.T) {
		var wg sync.WaitGroup
		answers := make(chan string, 10)
		for range 10 {
			wg.Go(func() { answers <- a.ingest(key, "tiga", ingestBody("WEB-4", "")).Body.String() })
		}
		wg.Wait()
		close(answers)
		want := <-answers
		for got := range answers {
			assert.Equal(t, want, got)
		}
	})
	// WEB-1 to WEB-4, and the one without an ID once.
	assert.Equal(t, 5, a.count("SELECT count(*) FROM leads"))
	assert.Equal(t, 5, a.count("SELECT count(*) FROM lead_events WHERE actor_kind = 'api_key'"))
}

// Two systems of one organization may both number their requests from one.
func TestPostgresIdempotencyKeysBelongToAnAPIKey(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	form, chat := a.newKey(s.access, false).key, a.newKey(s.access, false).key

	first := a.ingest(form, "1", ingestBody("WEB-1"))
	assert.EqualValues(t, 1, a.must(http.StatusOK, first)["created"])
	other := a.ingest(chat, "1", ingestBody("WA-1", "WA-2"))
	assert.EqualValues(t, 2, a.must(http.StatusOK, other)["created"], "not a conflict, and not the answer for the other key")
	assert.Empty(t, other.Header().Get("Idempotency-Replayed"))

	again := a.ingest(form, "1", ingestBody("WEB-1"))
	assert.Equal(t, first.Body.String(), again.Body.String())
	assert.Equal(t, "true", again.Header().Get("Idempotency-Replayed"))
	assert.Equal(t, 3, a.count("SELECT count(*) FROM leads"))
}

func TestPostgresAPIKeyLimit(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	other := a.register("budi@biliar88.id", "Biliar 88")
	create := func() *httptest.ResponseRecorder {
		return a.post(keysPath, s.access, map[string]any{"name": "Formulir situs"})
	}
	revoked := a.newKey(s.access, false)
	a.must(http.StatusNoContent, a.do(http.MethodDelete, keysPath+"/"+revoked.id, nil, withAccess(s.access)))
	for range 17 {
		a.must(http.StatusCreated, create())
	}

	// Three places are left for eight requests at once.
	var wg sync.WaitGroup
	codes := make(chan int, 8)
	for range 8 {
		wg.Go(func() { codes <- create().Code })
	}
	wg.Wait()
	close(codes)
	got := map[int]int{}
	for code := range codes {
		got[code]++
	}
	assert.Equal(t, map[int]int{http.StatusCreated: 3, http.StatusConflict: 5}, got)
	const active = "SELECT count(*) FROM api_keys k JOIN organizations o ON o.id = k.org_id WHERE o.slug = 'renovasi-rapi' AND revoked_at IS NULL"
	assert.Equal(t, 20, a.count(active))
	assert.NotContains(t, create().Body.String(), "corong_", "a refusal shows no key")
	a.newKey(other.access, false) // counts for itself

	var id string
	require.NoError(t, a.pool.QueryRow(t.Context(), "SELECT k.id::text FROM api_keys k JOIN organizations o ON o.id = k.org_id WHERE o.slug = 'renovasi-rapi' AND revoked_at IS NULL LIMIT 1").Scan(&id))
	a.must(http.StatusNoContent, a.do(http.MethodDelete, keysPath+"/"+id, nil, withAccess(s.access)))
	a.must(http.StatusCreated, create())
}

// Two senders with the same leads in another order each hold what the other one
// waits for, unless both insert in the same order.
func TestPostgresIngestOverlappingBatches(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	key := a.newKey(s.access, false).key

	const rounds, size = 8, 200
	for round := range rounds {
		ids := make([]string, size)
		for i := range ids {
			ids[i] = fmt.Sprintf("WEB-%d-%d", round, i)
		}
		reversed := slices.Clone(ids)
		slices.Reverse(reversed)

		var wg sync.WaitGroup
		codes := make([]int, 2)
		for i, batch := range [][]string{ids, reversed} {
			wg.Go(func() { codes[i] = a.ingest(key, fmt.Sprintf("%d-%d", round, i), ingestBody(batch...)).Code })
		}
		wg.Wait()
		require.Equal(t, []int{http.StatusOK, http.StatusOK}, codes, "round %d", round)
	}
	assert.Equal(t, rounds*size, a.count("SELECT count(*) FROM leads"))

	t.Run("the answer keeps the order of the request", func(t *testing.T) {
		body := a.must(http.StatusOK, a.ingest(key, "urutan", ingestBody("WEB-Z", "WEB-0-0", "WEB-A", "WEB-Z")))
		var statuses []any
		for _, lead := range body["leads"].([]any) {
			statuses = append(statuses, lead.(map[string]any)["status"])
		}
		assert.Equal(t, []any{"created", "duplicate", "created", "duplicate"}, statuses)
	})
}

func TestPostgresIngestRefusals(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	key := a.newKey(s.access, false)

	body := ingestBody("WEB-1", "WEB-2")
	leads := body["leads"].([]map[string]any)
	leads[1]["source"], leads[1]["partner"], leads[1]["contact_phone"] = "Radio", "Darma", "x"
	leads[1]["created_at"] = a.now.Add(time.Hour)
	assert.Equal(t, []string{
		"leads[1].contact_phone invalid_phone", "leads[1].created_at in_future",
		"leads[1].source unknown_source", "leads[1].partner unknown_partner",
	}, a.fieldCodes(a.ingest(key.key, "satu", body)))
	assert.Zero(t, a.count("SELECT count(*) FROM leads"), "one bad lead stops the batch")
	a.must(http.StatusOK, a.ingest(key.key, "satu", ingestBody("WEB-1")))

	assert.Equal(t, []string{"leads too_few"}, a.fieldCodes(a.ingest(key.key, "dua", ingestBody())))
	assert.Equal(t, []string{"leads too_many"}, a.fieldCodes(a.ingest(key.key, "dua", ingestBody(make([]string, 501)...))))
	assert.Equal(t, http.StatusOK, a.ingest(key.key, "dua", ingestBody(make([]string, 500)...)).Code)
	assert.Equal(t, http.StatusBadRequest, a.post(ingestPath, key.key, ingestBody("WEB-9")).Code, "no Idempotency-Key")
	assert.Equal(t, http.StatusRequestEntityTooLarge, a.ingest(key.key, "tiga", map[string]any{"x": string(make([]byte, 1<<20))}).Code)

	t.Run("keys and sessions are not interchangeable", func(t *testing.T) {
		assert.Equal(t, http.StatusUnauthorized, a.ingest(s.access, "empat", ingestBody("WEB-9")).Code)
		assert.Equal(t, http.StatusUnauthorized, a.get(leadsPath, key.key).Code)
	})
	t.Run("a revoked key", func(t *testing.T) {
		assert.Equal(t, http.StatusUnauthorized, a.ingest(key.key+"x", "empat", ingestBody("WEB-9")).Code)
		require.Equal(t, http.StatusNoContent, a.do(http.MethodDelete, keysPath+"/"+key.id, nil, withAccess(s.access)).Code)
		assert.Equal(t, http.StatusUnauthorized, a.ingest(key.key, "empat", ingestBody("WEB-9")).Code)
	})
}

func TestPostgresIngestSignature(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	strict, relaxed := a.newKey(s.access, true), a.newKey(s.access, false)

	body := ingestBody("WEB-1")
	raw, err := json.Marshal(body)
	require.NoError(t, err)
	unsigned := func(key apiKey, idempotencyKey string) int {
		return a.ingest(key.key, idempotencyKey, body).Code
	}
	send := func(key apiKey, idempotencyKey, signature string) int {
		return a.ingest(key.key, idempotencyKey, body, func(r *http.Request) {
			r.Header.Set("X-Corong-Signature", signature)
		}).Code
	}

	assert.Equal(t, http.StatusUnauthorized, unsigned(strict, "satu"))
	assert.Equal(t, http.StatusUnauthorized, send(strict, "satu", ""))
	assert.Equal(t, http.StatusUnauthorized, send(strict, "satu", ingest.Sign(relaxed.secret, "satu", raw, a.now)), "another key's secret")
	assert.Equal(t, http.StatusUnauthorized, send(strict, "satu", ingest.Sign(strict.secret, "satu", raw, a.now.Add(-6*time.Minute))), "expired")
	assert.Equal(t, http.StatusUnauthorized, send(strict, "satu", ingest.Sign(strict.secret, "satu", []byte("{}"), a.now)), "another body")
	assert.Zero(t, a.count("SELECT count(*) FROM leads"))
	signed := ingest.Sign(strict.secret, "satu", raw, a.now)
	assert.Equal(t, http.StatusUnauthorized, send(strict, "lain", signed), "another Idempotency-Key")
	assert.Equal(t, http.StatusOK, send(strict, "satu", signed))
	assert.Equal(t, http.StatusOK, send(strict, "satu", signed), "a retry is not refused")
	assert.Equal(t, 1, a.count("SELECT count(*) FROM leads"))

	assert.Equal(t, http.StatusOK, unsigned(relaxed, "dua"))
	assert.Equal(t, http.StatusUnauthorized, send(relaxed, "tiga", ""), "an empty signature is not the same as none")
	assert.Equal(t, http.StatusUnauthorized, send(relaxed, "tiga", "t=1,v1=00"), "a signature that is there has to be right")
}

// unreadable fails the test when the API reads the body.
type unreadable struct{ t *testing.T }

func (u unreadable) Read([]byte) (int, error) {
	u.t.Error("the body was read")
	return 0, io.EOF
}

func TestPostgresIngestChecksTheKeyBeforeTheBody(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	key := a.newKey(s.access, false)
	revoked := a.newKey(s.access, false)
	require.Equal(t, http.StatusNoContent, a.do(http.MethodDelete, keysPath+"/"+revoked.id, nil, withAccess(s.access)).Code)

	for name, token := range map[string]string{
		"unknown": "corong_aaaaaaaa_bbbb", "no key at all": "x", "wrong secret": key.key + "x", "revoked": revoked.key, "a session": s.access,
	} {
		req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, ingestPath, unreadable{t})
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Idempotency-Key", "satu")
		req.Header.Set("Authorization", "Bearer "+token)
		rec := httptest.NewRecorder()
		a.router.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, name)
	}
	assert.Equal(t, http.StatusRequestEntityTooLarge,
		a.ingest(key.key, "satu", map[string]any{"x": string(make([]byte, 1<<20))}).Code, "a good key still has the limit")
}

func TestPostgresIngestChecksInOrder(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.rates.Ingest = 2 })
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	busy, other := a.newKey(s.access, true), a.newKey(s.access, true)
	signature := func(values ...string) requestOption {
		return func(r *http.Request) { r.Header["X-Corong-Signature"] = values }
	}

	for range 5 {
		require.Equal(t, http.StatusUnauthorized, a.ingest(busy.key+"x", "satu", ingestBody("WEB-1")).Code)
	}
	for range 2 {
		assert.Equal(t, http.StatusUnauthorized, a.ingest(busy.key, "satu", ingestBody("WEB-1"), signature("t=1,v1=00")).Code,
			"wrong keys did not use up the limit of the right one")
	}
	req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, ingestPath, unreadable{t})
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", "satu")
	req.Header.Set("Authorization", "Bearer "+busy.key)
	rec := httptest.NewRecorder()
	a.router.ServeHTTP(rec, req)
	a.mustBeLimited(rec, "30") // wrong signatures count, and the body stays unread

	tooLarge := map[string]any{"x": string(make([]byte, 1<<20))}
	assert.Equal(t, http.StatusRequestEntityTooLarge, a.ingest(other.key, "satu", tooLarge, signature("t=1,v1=00")).Code,
		"the body comes before the signature")

	raw, err := json.Marshal(ingestBody("WEB-1"))
	require.NoError(t, err)
	good := ingest.Sign(other.secret, "satu", raw, a.now)
	assert.Equal(t, http.StatusBadRequest, a.ingest(other.key, "satu", ingestBody("WEB-1"), signature(good, "t=1,v1=00")).Code, "two signatures")
	assert.Equal(t, http.StatusBadRequest, a.do(http.MethodPost, ingestPath, ingestBody("WEB-1"), withAccess(other.key), signature(good),
		func(r *http.Request) { r.Header["Idempotency-Key"] = []string{"satu", "dua"} }).Code, "two Idempotency-Keys")
	assert.Zero(t, a.count("SELECT count(*) FROM leads"))
	a.must(http.StatusOK, a.ingest(other.key, "satu", ingestBody("WEB-1"), signature(good)))
}

func TestPostgresIngestBodyBreaksOff(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	key := a.newKey(s.access, false)

	req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, ingestPath, cutOff{strings.NewReader(`{"leads":[`), func() {}})
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", "satu")
	req.Header.Set("Authorization", "Bearer "+key.key)
	rec := httptest.NewRecorder()
	a.router.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusBadRequest, rec.Code, "not a fault of the server")
	assert.NotContains(t, a.logs.String(), "request failed")
	a.must(http.StatusOK, a.ingest(key.key, "satu", ingestBody("WEB-1"))) // the Idempotency-Key is still free
}

func TestPostgresAPIKeysStaySecret(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	key := a.newKey(s.access, false)
	a.must(http.StatusOK, a.ingest(key.key, "satu", ingestBody("WEB-1")))

	list := a.get(keysPath, s.access)
	item := a.must(http.StatusOK, list)["items"].([]any)[0].(map[string]any)
	assert.Equal(t, a.now.Format(time.RFC3339), item["last_used_at"])
	var stored string
	require.NoError(t, a.pool.QueryRow(t.Context(), "SELECT string_agg(t::text, ' ') FROM api_keys t").Scan(&stored))
	for name, text := range map[string]string{"list": list.Body.String(), "database": stored, "logs": a.logs.String()} {
		assert.NotContains(t, text, key.key, name)
		assert.NotContains(t, text, key.secret, name)
	}
	assert.Equal(t, 1, a.count("SELECT count(*) FROM audit_log WHERE action = 'api_key.created' AND entity_id = $1", key.id))
}
