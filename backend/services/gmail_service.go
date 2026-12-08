package services

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/mail"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var (
	emailPattern       = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)
	emailTemplateToken = regexp.MustCompile(`\{\s*([a-zA-Z0-9_]+)\s*\}`)
)

func RefreshGmailAccessToken(ctx context.Context, clientID, clientSecret, refreshToken string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	form := url.Values{
		"grant_type":    {"refresh_token"},
		"client_id":     {clientID},
		"client_secret": {clientSecret},
		"refresh_token": {refreshToken},
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://oauth2.googleapis.com/token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()
	var result struct {
		AccessToken string `json:"access_token"`
		Error       string `json:"error"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&result); err != nil {
		return "", fmt.Errorf("token endpoint returned an invalid response (HTTP %d)", response.StatusCode)
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 || result.AccessToken == "" {
		if result.Error == "" {
			result.Error = "token exchange rejected"
		}
		return "", fmt.Errorf("%s (HTTP %d)", result.Error, response.StatusCode)
	}
	return result.AccessToken, nil
}

func SendGmailMessage(ctx context.Context, accessToken, raw string) error {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	payload, err := json.Marshal(map[string]string{"raw": raw})
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+accessToken)
	request.Header.Set("Content-Type", "application/json")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return fmt.Errorf("Gmail API rejected message (HTTP %d): %s", response.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

func BuildEmailBlastMessage(variables map[string]string, subject, bodyHTML, bodyText, senderName, senderEmail string) (string, error) {
	email := strings.TrimSpace(variables["email"])
	address, err := mail.ParseAddress(email)
	if err != nil || address.Address != email || !emailPattern.MatchString(email) {
		return "", errors.New("invalid recipient email address")
	}
	senderAddress, err := mail.ParseAddress(strings.TrimSpace(senderEmail))
	if err != nil || senderAddress.Address != strings.TrimSpace(senderEmail) || !emailPattern.MatchString(senderEmail) {
		return "", errors.New("invalid sender email address")
	}
	if strings.ContainsAny(senderEmail, "\r\n") || strings.ContainsAny(email, "\r\n") {
		return "", errors.New("invalid email address header")
	}
	variables["sender_name"] = senderName
	variables["sender_email"] = senderEmail
	subject = EmailSafeFormat(subject, variables)
	bodyHTML = EmailSafeFormat(bodyHTML, variables)
	bodyText = EmailSafeFormat(bodyText, variables)
	var message bytes.Buffer
	message.WriteString("To: " + mime.QEncoding.Encode("UTF-8", EmailSafeFormat(variables["name"], variables)) + " <" + email + ">\r\n")
	message.WriteString("From: " + mime.QEncoding.Encode("UTF-8", senderName) + " <" + senderEmail + ">\r\n")
	message.WriteString("Subject: " + mime.QEncoding.Encode("UTF-8", subject) + "\r\n")
	message.WriteString("MIME-Version: 1.0\r\n")
	if bodyText != "" {
		boundary := "scoutr-alt-" + strconv.FormatInt(time.Now().UnixNano(), 36)
		message.WriteString("Content-Type: multipart/alternative; boundary=\"" + boundary + "\"\r\n\r\n")
		message.WriteString("--" + boundary + "\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n")
		writeEmailMIMEBase64(&message, []byte(bodyText))
		message.WriteString("--" + boundary + "\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n")
		writeEmailMIMEBase64(&message, []byte(bodyHTML))
		message.WriteString("--" + boundary + "--\r\n")
	} else {
		message.WriteString("Content-Type: text/html; charset=UTF-8\r\n")
		message.WriteString("Content-Transfer-Encoding: base64\r\n\r\n")
		writeEmailMIMEBase64(&message, []byte(bodyHTML))
	}
	return base64.RawURLEncoding.EncodeToString(message.Bytes()), nil
}

func writeEmailMIMEBase64(message *bytes.Buffer, content []byte) {
	encoded := base64.StdEncoding.EncodeToString(content)
	for len(encoded) > 76 {
		message.WriteString(encoded[:76] + "\r\n")
		encoded = encoded[76:]
	}
	if encoded != "" {
		message.WriteString(encoded + "\r\n")
	}
}

func EmailSafeFormat(template string, variables map[string]string) string {
	return emailTemplateToken.ReplaceAllStringFunc(template, func(match string) string {
		token := emailTemplateToken.FindStringSubmatch(match)
		for key, value := range variables {
			if strings.EqualFold(key, token[1]) {
				return value
			}
		}
		return match
	})
}
