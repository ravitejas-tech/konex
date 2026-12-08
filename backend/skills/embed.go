// Package skills holds the source files of the Claude Agent Skills this app publishes.
package skills

import "embed"

// FS contains one directory per skill; each directory is uploaded to the Skills API as-is.
//
//go:embed thob-campaign-manager thob-email-writer
var FS embed.FS
