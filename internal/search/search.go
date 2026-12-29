package search

import (
	"fmt"
	"log/slog"

	"github.com/blevesearch/bleve/v2"
	"github.com/blevesearch/bleve/v2/analysis/analyzer/custom"
	"github.com/blevesearch/bleve/v2/analysis/token/unicodenorm"
	"github.com/blevesearch/bleve/v2/analysis/tokenizer/unicode"
	"github.com/blevesearch/bleve/v2/mapping"
	blevequery "github.com/blevesearch/bleve/v2/search/query"
)

// Document types indexed in Bleve.
const (
	DocTypeBook  = "book"
	DocTypeManga = "manga"
	DocTypePaper = "paper"
)

// SearchDoc is the document stored in the search index.
type SearchDoc struct {
	ID          string `json:"id"`
	Type        string `json:"type"`
	Title       string `json:"title"`
	Author      string `json:"author"`
	Description string `json:"description"`
	Content     string `json:"content"`
	ISBN        string `json:"isbn"`
	DOI         string `json:"doi"`
	Tags        string `json:"tags"`
}

// SearchResult represents a single search hit.
type SearchResult struct {
	ID    string  `json:"id"`
	Type  string  `json:"type"`
	Score float64 `json:"score"`
}

type Index struct {
	index bleve.Index
	log   *slog.Logger
}

func Open(path string, logger *slog.Logger) (*Index, error) {
	idx, err := bleve.Open(path)
	if err == bleve.ErrorIndexPathDoesNotExist {
		idx, err = bleve.New(path, buildMapping())
	}
	if err != nil {
		return nil, fmt.Errorf("open search index: %w", err)
	}

	return &Index{index: idx, log: logger}, nil
}

func (s *Index) Close() error {
	return s.index.Close()
}

func (s *Index) IndexDoc(doc SearchDoc) error {
	return s.index.Index(doc.Type+":"+doc.ID, doc)
}

func (s *Index) DeleteDoc(docType, id string) error {
	return s.index.Delete(docType + ":" + id)
}

func (s *Index) Search(query string, docType string, offset, limit int) ([]SearchResult, int, error) {
	return s.search(query, docType, nil, offset, limit)
}

// SearchWithin restricts matches to allowedDocs (in "type:id" form) before
// pagination, so both the page and the total reflect only allowed documents.
func (s *Index) SearchWithin(query string, docType string, allowedDocs []string, offset, limit int) ([]SearchResult, int, error) {
	if len(allowedDocs) == 0 {
		return nil, 0, nil
	}
	return s.search(query, docType, allowedDocs, offset, limit)
}

func (s *Index) search(query string, docType string, allowedDocs []string, offset, limit int) ([]SearchResult, int, error) {
	var q blevequery.Query = bleve.NewQueryStringQuery(query)
	if docType != "" {
		typeQuery := bleve.NewTermQuery(docType)
		typeQuery.SetField("type")
		q = bleve.NewConjunctionQuery(q, typeQuery)
	}
	if allowedDocs != nil {
		q = bleve.NewConjunctionQuery(q, bleve.NewDocIDQuery(allowedDocs))
	}

	req := bleve.NewSearchRequestOptions(q, limit, offset, false)
	req.Fields = []string{"type"}

	res, err := s.index.Search(req)
	if err != nil {
		return nil, 0, fmt.Errorf("search: %w", err)
	}

	var results []SearchResult
	for _, hit := range res.Hits {
		// Parse ID from "type:id" format
		docID := hit.ID
		hitType := ""
		if fields, ok := hit.Fields["type"].(string); ok {
			hitType = fields
		}
		// Strip the "type:" prefix
		for _, prefix := range []string{DocTypeBook + ":", DocTypeManga + ":", DocTypePaper + ":"} {
			if len(docID) > len(prefix) && docID[:len(prefix)] == prefix {
				docID = docID[len(prefix):]
				break
			}
		}

		results = append(results, SearchResult{
			ID:    docID,
			Type:  hitType,
			Score: hit.Score,
		})
	}

	return results, int(res.Total), nil
}

func buildMapping() mapping.IndexMapping {
	indexMapping := bleve.NewIndexMapping()

	analyzerName := "standard"
	err := indexMapping.AddCustomAnalyzer("cjk_analyzer", map[string]interface{}{
		"type":      custom.Name,
		"tokenizer": unicode.Name,
		"token_filters": []string{
			unicodenorm.Name,
		},
	})
	if err == nil {
		analyzerName = "cjk_analyzer"
	}

	textFieldMapping := bleve.NewTextFieldMapping()
	textFieldMapping.Analyzer = analyzerName

	keywordFieldMapping := bleve.NewKeywordFieldMapping()

	docMapping := bleve.NewDocumentMapping()
	docMapping.AddFieldMappingsAt("title", textFieldMapping)
	docMapping.AddFieldMappingsAt("author", textFieldMapping)
	docMapping.AddFieldMappingsAt("description", textFieldMapping)
	docMapping.AddFieldMappingsAt("content", textFieldMapping)
	docMapping.AddFieldMappingsAt("tags", textFieldMapping)
	docMapping.AddFieldMappingsAt("type", keywordFieldMapping)
	docMapping.AddFieldMappingsAt("isbn", keywordFieldMapping)
	docMapping.AddFieldMappingsAt("doi", keywordFieldMapping)

	indexMapping.DefaultMapping = docMapping
	indexMapping.DefaultAnalyzer = analyzerName
	return indexMapping
}
