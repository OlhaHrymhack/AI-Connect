package main

import (
	"context"
	"github.com/triageagent-dev/x-ray/v2/pkg/xray"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// An isolated fixture exercises both paths against the same local model as run.sh.
func TestReopen(t *testing.T) {
	t.Chdir(t.TempDir())
	for _, dir := range []string{"src", "docs", ".data/xray"} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	for path, body := range map[string]string{"docs/lessons.md": strings.Repeat("Пошук Copilot\n", 140), "src/chat.ts": "export function translate(text: string) { return text }"} {
		if err := os.WriteFile(path, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	ctx := context.Background()
	rev := strings.Repeat("a", 40)
	root := filepath.Join(t.TempDir(), "source")
	if err := os.Mkdir(root, 0700); err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{"docs", "src"} {
		if err := os.Rename(dir, filepath.Join(root, dir)); err != nil {
			t.Fatal(err)
		}
	}
	for _, path := range []string{root, "missing-source"} {
		idx, err := openIndex(ctx, path, rev)
		if err != nil {
			t.Fatal(err)
		}
		items, err := idx.docs.List(ctx)
		if err != nil || len(items) != 2 || items[0].Kind != xray.KindOperationalPattern {
			t.Fatalf("memory: %d %v", len(items), err)
		}
		hits, err := idx.graph.SearchGraph(ctx, "translate")
		if err != nil || len(hits.Results) == 0 || !strings.Contains(hits.Results[0].QN, "chat.ts") {
			t.Fatalf("graph: %v %v", hits, err)
		}
	}
}
