// Local, read-only AI Connect index built with the X-Ray SDK.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"html/template"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/mark3labs/mcp-go/mcp"
	"github.com/mark3labs/mcp-go/server"
	"github.com/triageagent-dev/x-ray/v2/pkg/codegraph"
	"github.com/triageagent-dev/x-ray/v2/pkg/memory"
	"github.com/triageagent-dev/x-ray/v2/pkg/xray"
)

const address = "127.0.0.1:4324"
const endpoint = "http://127.0.0.1:11535"
const model = "nomic-embed-text"

type index struct {
	docs     *memory.Store
	graph    *codegraph.Graph
	revision string
}

func importDocs(ctx context.Context, store *memory.Store, root string) error {
	return filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(path, ".md") {
			return nil
		}
		name, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		kind := xray.KindStableFact
		switch {
		case strings.HasPrefix(name, "docs/handoffs/"):
			kind = xray.KindRecentChange
		case strings.HasPrefix(name, ".claude/"), name == "docs/lessons.md":
			kind = xray.KindOperationalPattern
		case name == "docs/now.md", name == "docs/TASKS.md":
			kind = xray.KindActiveConcern
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		text := []rune(strings.TrimSpace(string(data)))
		for part := 1; len(text) > 0; part++ {
			end := min(len(text), 1500)
			if end < len(text) {
				for n := end; n > 750; n-- {
					if text[n-1] == '\n' {
						end = n
						break
					}
				}
			}
			title := fmt.Sprintf("%s · %d", name, part)
			_, err = store.Upsert(ctx, xray.Write{Title: title, Content: string(text[:end]), Kind: kind, Scope: xray.ScopePublic, Confidence: "high", Tags: []string{name}})
			if err != nil {
				return fmt.Errorf("%s: %w", title, err)
			}
			text = text[end:]
		}
		return nil
	})
}

func openIndex(ctx context.Context, root, rev string) (*index, error) {
	if len(rev) != 40 || strings.Trim(rev, "0123456789abcdef") != "" {
		return nil, fmt.Errorf("invalid revision")
	}
	dir := filepath.Join(".data/xray", "v1-"+rev)
	emb, err := codegraph.NewEmbeddings(ctx, endpoint, model, 256, 1500)
	if err != nil {
		return nil, err
	}
	open := func(path string) (*memory.Store, error) {
		return memory.New(ctx, memory.WithFile(filepath.Join(path, "memory.json")), memory.WithEmbeddings(endpoint, model, 256), memory.WithMaxInputChars(2000), memory.WithWriteDedup(false))
	}
	if _, err := os.Stat(dir); err == nil {
		docs, err := open(dir)
		if err != nil {
			return nil, err
		}
		graph, err := codegraph.Load(ctx, filepath.Join(dir, "graph.gz"), emb)
		return &index{docs, graph, rev}, err
	}
	tmp, err := os.MkdirTemp(".data/xray", "building-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmp)
	docs, err := open(tmp)
	if err != nil {
		return nil, err
	}
	log.Print("Indexing project memory")
	if err = importDocs(ctx, docs, root); err != nil {
		return nil, err
	}
	if err = docs.Close(); err != nil {
		return nil, err
	}
	log.Print("Building Tree-sitter graph")
	graph, err := codegraph.Build(ctx, emb, codegraph.Repo{Label: "AI-Connect", Path: root})
	if err != nil {
		return nil, err
	}
	if err = graph.Save(ctx, filepath.Join(tmp, "graph.gz")); err != nil {
		return nil, err
	}
	if err = os.Rename(tmp, dir); err != nil {
		return nil, err
	}
	return &index{docs, graph, rev}, nil
}

func (idx *index) search(ctx context.Context, tool, q string) (any, error) {
	if len(q) > 600 || strings.TrimSpace(q) == "" {
		return nil, fmt.Errorf("expected 1–600 bytes of search text")
	}
	if tool == "search_memory" {
		return idx.docs.Search(ctx, q, xray.WithLimit(6))
	}
	return idx.graph.SearchGraph(ctx, q, xray.Limit(8))
}

func (idx *index) handler() http.Handler {
	api := server.NewMCPServer("ai-connect-xray", "1.0")
	for tool, description := range map[string]string{"search_memory": "Find AI Connect decisions, tasks, skills and handoffs", "search_graph": "Search AI Connect source symbols and locations"} {
		api.AddTool(mcp.NewTool(tool, mcp.WithDescription(description), mcp.WithString("query", mcp.Required())), func(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
			result, err := idx.search(ctx, tool, req.GetString("query", ""))
			if err != nil {
				return mcp.NewToolResultError(err.Error()), nil
			}
			return mcp.NewToolResultJSON(result)
		})
	}
	mux := http.NewServeMux()
	mux.Handle("/mcp", server.NewStreamableHTTPServer(api))
	page := template.Must(template.ParseFiles("tools/xray/index.html"))
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if err := page.Execute(w, idx.revision[:8]); err != nil {
			log.Print(err)
		}
	})
	mux.HandleFunc("POST /search", func(w http.ResponseWriter, r *http.Request) {
		result, err := idx.search(r.Context(), r.FormValue("tool"), r.FormValue("query"))
		if err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(result)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if origin := r.Header.Get("Origin"); r.Host != address || (origin != "" && origin != "http://"+address) || r.Header.Get("Sec-Fetch-Site") == "cross-site" {
			http.Error(w, "Forbidden", 403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
		r.Body = http.MaxBytesReader(w, r.Body, 65536)
		mux.ServeHTTP(w, r)
	})
}

func main() {
	listener, err := net.Listen("tcp", address)
	if err != nil {
		log.Fatal(err)
	}
	client := http.Client{Timeout: 5 * time.Second}
	resp, err := client.Post(endpoint+"/api/show", "application/json", strings.NewReader(`{"model":"nomic-embed-text"}`))
	if err != nil || resp.StatusCode != 200 {
		log.Fatal("Start local Ollama on port 11535 and pull nomic-embed-text")
	}
	resp.Body.Close()
	idx, err := openIndex(context.Background(), os.Args[1], os.Args[2])
	if err != nil {
		log.Fatal(err)
	}
	log.Print("Ready at http://" + address)
	srv := http.Server{Handler: idx.handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, IdleTimeout: time.Minute}
	log.Fatal(srv.Serve(listener))
}
