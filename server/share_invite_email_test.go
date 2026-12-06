package drive

import (
	"strings"
	"testing"
)

func TestShareInviteEmailEscapesUserText(t *testing.T) {
	email := buildShareInviteEmail(shareInviteFields{
		SenderName:    `Eve <script>alert(1)</script>`,
		RecipientName: `Bob <b>&</b>`,
		ItemName:      `Q3 "plan" & <a href="https://evil.example">click</a>`,
		Message:       `<img src=x onerror=alert(1)> & "hi"`,
		Link:          `https://drive.example/x?a=1&b="><script>alert(2)</script>`,
	})

	for _, raw := range []string{"<script", "<a href=\"https://evil", "<img", "<b>", `"><`} {
		if strings.Contains(email.HTML, raw) {
			t.Errorf("HTML holds raw %q:\n%s", raw, email.HTML)
		}
	}
	for _, escaped := range []string{
		"Eve &lt;script&gt;alert(1)&lt;/script&gt;",
		"Hi Bob &lt;b&gt;&amp;&lt;/b&gt;,",
		"Q3 &#34;plan&#34; &amp; &lt;a href=&#34;https://evil.example&#34;&gt;click&lt;/a&gt;",
		"&lt;img src=x onerror=alert(1)&gt; &amp; &#34;hi&#34;",
		`href="https://drive.example/x?a=1&amp;b=&#34;&gt;&lt;script&gt;alert(2)&lt;/script&gt;"`,
	} {
		if !strings.Contains(email.HTML, escaped) {
			t.Errorf("HTML does not hold %q:\n%s", escaped, email.HTML)
		}
	}

	// The plain-text part is not HTML, so it keeps the text as typed.
	for _, plain := range []string{
		`Hi Bob <b>&</b>,`,
		`Eve <script>alert(1)</script> shared "Q3 "plan" & <a href="https://evil.example">click</a>" with you.`,
		`"<img src=x onerror=alert(1)> & "hi""`,
		`Open: https://drive.example/x?a=1&b="><script>alert(2)</script>`,
	} {
		if !strings.Contains(email.Text, plain) {
			t.Errorf("Text does not hold %q:\n%s", plain, email.Text)
		}
	}
}

func TestShareInviteEmailSubjectHasNoLineBreaks(t *testing.T) {
	email := buildShareInviteEmail(shareInviteFields{
		SenderName: "Eve\r\nBcc: victim@example.com",
		ItemName:   "report\n.pdf",
		Link:       "https://drive.example/x",
	})
	if strings.ContainsAny(email.Subject, "\r\n") {
		t.Fatalf("Subject holds a line break: %q", email.Subject)
	}
	want := `Eve  Bcc: victim@example.com shared "report .pdf" with you`
	if email.Subject != want {
		t.Fatalf("Subject = %q, want %q", email.Subject, want)
	}
}

func TestShareInviteEmailWithoutMessageOrName(t *testing.T) {
	email := buildShareInviteEmail(shareInviteFields{
		SenderName: "Ann",
		ItemName:   "notes",
		Link:       "https://drive.example/x",
	})
	if !strings.Contains(email.HTML, "<p>Hi,</p>") {
		t.Errorf("HTML has no bare greeting:\n%s", email.HTML)
	}
	if strings.Contains(email.HTML, "border-left") {
		t.Errorf("HTML holds a message block with no message:\n%s", email.HTML)
	}
	wantText := "Hi,\n\nAnn shared \"notes\" with you.\n\nOpen: https://drive.example/x\n"
	if email.Text != wantText {
		t.Errorf("Text = %q, want %q", email.Text, wantText)
	}
}
