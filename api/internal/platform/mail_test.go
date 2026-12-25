package platform

import (
	"bufio"
	"context"
	"crypto/tls"
	"crypto/x509"
	"io"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/http/httptest"
	"net/mail"
	"net/textproto"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeMailServer speaks enough SMTP for one message.
type fakeMailServer struct {
	addr string
	// Offers STARTTLS if set.
	tls *tls.Config
	// Answers that differ from the usual ones, by command.
	answers map[string]string
	// The answer to the message itself, if it is not taken.
	refusal string
	// What arrived, once the connection is closed.
	commands chan []string
	message  chan string
}

func startMailServer(t *testing.T, s *fakeMailServer) *fakeMailServer {
	t.Helper()
	listener, err := (&net.ListenConfig{}).Listen(t.Context(), "tcp", "127.0.0.1:0")
	require.NoError(t, err)
	t.Cleanup(func() { _ = listener.Close() })
	s.addr = listener.Addr().String()
	s.commands, s.message = make(chan []string, 1), make(chan string, 1)
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		s.serve(conn)
	}()
	return s
}

func (s *fakeMailServer) serve(conn net.Conn) {
	defer func() { _ = conn.Close() }()
	var commands []string
	defer func() { s.commands <- commands }()
	reader := bufio.NewReader(conn)
	say := func(line string) { _, _ = io.WriteString(conn, line+"\r\n") }
	say("220 mail.test ESMTP")
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimSpace(line)
		commands = append(commands, line)
		verb, _, _ := strings.Cut(line, " ")
		if answer, ok := s.answers[verb]; ok {
			say(answer)
			continue
		}
		switch _, encrypted := conn.(*tls.Conn); verb {
		case "EHLO":
			if s.tls != nil && !encrypted {
				say("250-mail.test\r\n250 STARTTLS")
			} else {
				say("250-mail.test\r\n250 AUTH PLAIN")
			}
		case "STARTTLS":
			say("220 go ahead")
			secured := tls.Server(conn, s.tls)
			conn, reader = secured, bufio.NewReader(secured)
		case "AUTH":
			say("235 welcome")
		case "DATA":
			say("354 go ahead")
			body, err := textproto.NewReader(reader).ReadDotBytes()
			if err != nil {
				return
			}
			if s.refusal != "" {
				say(s.refusal)
				continue
			}
			s.message <- string(body)
			say("250 queued")
		default:
			say("250 fine")
		}
	}
}

const recipient = "ani@renovasirapi.id"

func mailTo(s *fakeMailServer) Mail {
	return Mail{Addr: s.addr, From: mail.Address{Name: "Corong", Address: "undangan@corong.example"}}
}

func TestMailMessage(t *testing.T) {
	s := startMailServer(t, &fakeMailServer{})
	text := "Halo,\n\nTerima di https://corong.example/undangan#" + strings.Repeat("aZ0_-", 20) + "\n.\nSampai jumpa – Sari\n"
	require.NoError(t, mailTo(s).Send(t.Context(), recipient, "Undangan ke Rapi\r\nBcc: semua@renovasirapi.id", text))

	assert.Contains(t, <-s.commands, "RCPT TO:<"+recipient+">")
	received, err := mail.ReadMessage(strings.NewReader(<-s.message))
	require.NoError(t, err)
	assert.Empty(t, received.Header.Get("Bcc"), "a subject cannot add a header")
	subject, err := new(mime.WordDecoder).DecodeHeader(received.Header.Get("Subject"))
	require.NoError(t, err)
	assert.Equal(t, "Undangan ke Rapi\r\nBcc: semua@renovasirapi.id", subject)
	assert.Equal(t, `"Corong" <undangan@corong.example>`, received.Header.Get("From"))
	assert.Equal(t, "<"+recipient+">", received.Header.Get("To"))
	assert.Regexp(t, `^<[0-9a-f-]{36}@corong\.example>$`, received.Header.Get("Message-Id"))
	_, err = received.Header.Date()
	assert.NoError(t, err)
	body, err := io.ReadAll(quotedprintable.NewReader(received.Body))
	require.NoError(t, err)
	assert.Equal(t, text, strings.ReplaceAll(string(body), "\r\n", "\n"))
}

func TestMailUsesTLSBeforeThePassword(t *testing.T) {
	// Only for its certificate, which is valid for 127.0.0.1.
	https := httptest.NewTLSServer(nil)
	defer https.Close()
	roots := x509.NewCertPool()
	roots.AddCert(https.Certificate())
	offer := &tls.Config{Certificates: https.TLS.Certificates, MinVersion: tls.VersionTLS12}

	s := startMailServer(t, &fakeMailServer{tls: offer})
	m := mailTo(s)
	m.Username, m.Password, m.RequireTLS = "corong", "rahasia", true
	m.TLS = &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}
	require.NoError(t, m.Send(t.Context(), recipient, "Undangan", "Halo\n"))
	commands := <-s.commands
	require.GreaterOrEqual(t, len(commands), 4)
	assert.Equal(t, "STARTTLS", commands[1])
	assert.True(t, strings.HasPrefix(commands[3], "AUTH PLAIN "), commands[3])

	stranger := startMailServer(t, &fakeMailServer{tls: offer})
	m.Addr, m.TLS = stranger.addr, nil
	var unknown x509.UnknownAuthorityError
	require.ErrorAs(t, m.Send(t.Context(), recipient, "Undangan", "Halo\n"), &unknown, "a certificate nobody vouches for")

	plain := startMailServer(t, &fakeMailServer{})
	m.Addr = plain.addr
	require.ErrorContains(t, m.Send(t.Context(), recipient, "Undangan", "Halo\n"), "STARTTLS: the server does not offer it")
	for _, command := range <-plain.commands {
		assert.NotContains(t, command, "AUTH")
		assert.NotContains(t, command, "MAIL")
	}
}

func TestMailFailures(t *testing.T) {
	assert.ErrorIs(t, Mail{}.Send(t.Context(), recipient, "Undangan", "Halo\n"), ErrNoMailServer)

	for verb, answer := range map[string]string{
		"MAIL": "451 try later",
		"RCPT": "550 5.1.1 <" + recipient + "> unknown",
		"DATA": "554 no",
	} {
		s := startMailServer(t, &fakeMailServer{answers: map[string]string{verb: answer}})
		err := mailTo(s).Send(t.Context(), recipient, "Undangan", "Halo\n")
		require.ErrorContains(t, err, verb+": the server answered "+answer[:3])
		assert.NotContains(t, err.Error(), recipient)
	}

	// Spam filters only refuse once they have read the message.
	filter := startMailServer(t, &fakeMailServer{refusal: "554 5.7.1 no mail for <" + recipient + ">"})
	err := mailTo(filter).Send(t.Context(), recipient, "Undangan", "Halo\n")
	require.ErrorContains(t, err, "DATA: the server answered 554")
	assert.NotContains(t, err.Error(), recipient)

	// By then it has the message, so the invite in it has to stay.
	hasty := startMailServer(t, &fakeMailServer{answers: map[string]string{"QUIT": "421 closing"}})
	require.NoError(t, mailTo(hasty).Send(t.Context(), recipient, "Undangan", "Halo\n"))
	assert.NotEmpty(t, <-hasty.message)

	// Takes the connection and never says anything.
	silent, err := (&net.ListenConfig{}).Listen(t.Context(), "tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer func() { _ = silent.Close() }()
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	start := time.Now()
	err = Mail{Addr: silent.Addr().String()}.Send(ctx, recipient, "Undangan", "Halo\n")
	require.ErrorIs(t, err, context.DeadlineExceeded)
	assert.Less(t, time.Since(start), 5*time.Second)
}
