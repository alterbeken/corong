package platform

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"net/textproto"
	"strings"
	"time"

	"github.com/google/uuid"
)

// MailTimeout is for one whole message, from the connection to the last answer.
const MailTimeout = 10 * time.Second

// ErrNoMailServer means that nobody set SMTP_ADDR.
var ErrNoMailServer = errors.New("no mail server is configured")

// Mail sends plain text through an SMTP server.
type Mail struct {
	// Addr is host:port. Without it every message fails with ErrNoMailServer.
	Addr               string
	Username, Password string
	From               mail.Address
	// RequireTLS refuses a server that does not offer STARTTLS. Without it, a
	// message goes out unencrypted to a server that has none.
	RequireTLS bool
	// TLS is nil except in tests.
	TLS *tls.Config
}

// Send returns once the server has taken the message. Its errors never contain
// the recipient, so they can be logged.
func (m Mail) Send(ctx context.Context, to, subject, text string) error {
	if m.Addr == "" {
		return ErrNoMailServer
	}
	ctx, cancel := context.WithTimeout(ctx, MailTimeout)
	defer cancel()
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", m.Addr)
	if err != nil {
		return fmt.Errorf("connect to the mail server: %w", err)
	}
	// Closing the connection ends whatever the client is waiting for.
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	defer func() { _ = conn.Close() }()

	step, err := m.deliver(conn, to, m.message(to, subject, text))
	if err != nil {
		if ctx.Err() != nil {
			err = ctx.Err()
		}
		return fmt.Errorf("send mail, %s: %w", step, withoutReply(err))
	}
	return nil
}

// deliver returns the step that failed next to the error.
func (m Mail) deliver(conn net.Conn, to string, message []byte) (step string, err error) {
	host, _, err := net.SplitHostPort(m.Addr)
	if err != nil {
		return "address", err
	}
	c, err := smtp.NewClient(conn, host)
	if err != nil {
		return "greeting", err
	}
	if ok, _ := c.Extension("STARTTLS"); ok {
		config := m.TLS.Clone()
		if config == nil {
			config = &tls.Config{MinVersion: tls.VersionTLS12}
		}
		config.ServerName = host
		if err := c.StartTLS(config); err != nil {
			return "STARTTLS", err
		}
	} else if m.RequireTLS {
		return "STARTTLS", errors.New("the server does not offer it")
	}
	if m.Username != "" {
		if err := c.Auth(smtp.PlainAuth("", m.Username, m.Password, host)); err != nil {
			return "AUTH", err
		}
	}
	if err := c.Mail(m.From.Address); err != nil {
		return "MAIL", err
	}
	if err := c.Rcpt(to); err != nil {
		return "RCPT", err
	}
	w, err := c.Data()
	if err != nil {
		return "DATA", err
	}
	if _, err := w.Write(message); err != nil {
		return "DATA", err
	}
	if err := w.Close(); err != nil {
		return "DATA", err
	}
	// The message is on its way, whatever the server says to this.
	_ = c.Quit()
	return "", nil
}

// withoutReply keeps the code of a refusal and drops its text, because servers
// like to repeat the address in it.
func withoutReply(err error) error {
	var refused *textproto.Error
	if errors.As(err, &refused) {
		return fmt.Errorf("the server answered %d", refused.Code)
	}
	return err
}

func (m Mail) message(to, subject, text string) []byte {
	_, domain, _ := strings.Cut(m.From.Address, "@")
	headers := []string{
		"From: " + m.From.String(),
		"To: " + (&mail.Address{Address: to}).String(),
		// Encodes line breaks too, so a name cannot add a header.
		"Subject: " + mime.QEncoding.Encode("utf-8", subject),
		"Date: " + time.Now().Format(time.RFC1123Z),
		"Message-ID: <" + uuid.NewString() + "@" + domain + ">",
		"MIME-Version: 1.0",
		"Content-Type: text/plain; charset=utf-8",
		"Content-Transfer-Encoding: quoted-printable",
	}
	var b strings.Builder
	for _, header := range headers {
		b.WriteString(header + "\r\n")
	}
	b.WriteString("\r\n")
	// Writing to a strings.Builder cannot fail.
	body := quotedprintable.NewWriter(&b)
	_, _ = body.Write([]byte(strings.ReplaceAll(text, "\n", "\r\n")))
	_ = body.Close()
	return []byte(b.String())
}
