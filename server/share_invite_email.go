package drive

import (
	"fmt"
	"html"
	"strings"

	"tinycld.org/core/mailer"
	"tinycld.org/packages/drive/api"
)

// shareInviteFields are the values of one share invite email. Every field
// except Link can come from a user, so the HTML part escapes all of them.
type shareInviteFields struct {
	SenderName    string
	RecipientName string
	ItemName      string
	Message       string
	Link          string
}

type shareInviteEmail struct {
	Subject string
	HTML    string
	Text    string
}

// The subject is a header: a CR or LF from a user-supplied name would start
// a new header line in a mailer that writes it raw.
var subjectLineBreaks = strings.NewReplacer("\r", " ", "\n", " ")

// shareInviteMessage addresses the invite to r and greets r by name.
func shareInviteMessage(r api.ShareRecipient, f shareInviteFields) *mailer.Message {
	f.RecipientName = r.Name
	email := buildShareInviteEmail(f)
	return &mailer.Message{
		To:      []mailer.Recipient{{Name: r.Name, Email: r.Email}},
		Subject: email.Subject,
		HTML:    email.HTML,
		Text:    email.Text,
	}
}

func buildShareInviteEmail(f shareInviteFields) shareInviteEmail {
	greeting := "Hi"
	if f.RecipientName != "" {
		greeting = "Hi " + f.RecipientName
	}
	esc := html.EscapeString

	var body strings.Builder
	fmt.Fprintf(&body, `<div style="font-family: sans-serif; max-width: 500px;">
<p>%s,</p>
<p><strong>%s</strong> shared &ldquo;%s&rdquo; with you.</p>`,
		esc(greeting), esc(f.SenderName), esc(f.ItemName))
	if f.Message != "" {
		fmt.Fprintf(&body, `<p style="color: #555; border-left: 3px solid #ddd; padding-left: 12px;">%s</p>`, esc(f.Message))
	}
	fmt.Fprintf(&body, `<p><a href="%s" style="display: inline-block; padding: 10px 24px; background: #1a73e8; color: #fff; text-decoration: none; border-radius: 6px;">Open</a></p>
<p style="color: #888; font-size: 13px;">Or copy this link: %s</p>
</div>`, esc(f.Link), esc(f.Link))

	quotedMessage := ""
	if f.Message != "" {
		quotedMessage = fmt.Sprintf("\"%s\"\n\n", f.Message)
	}
	text := fmt.Sprintf("%s,\n\n%s shared \"%s\" with you.\n\n%sOpen: %s\n",
		greeting, f.SenderName, f.ItemName, quotedMessage, f.Link)

	subject := fmt.Sprintf("%s shared \"%s\" with you", f.SenderName, f.ItemName)

	return shareInviteEmail{
		Subject: subjectLineBreaks.Replace(subject),
		HTML:    body.String(),
		Text:    text,
	}
}
