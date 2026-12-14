package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestFolderKeepsOriginalAndUnpairedFiles(t *testing.T) {
	dir := t.TempDir()
	originals := []string{"花/春.png", "嵌套/web.WEBP", "根.jpg"}
	extras := []string{"花/.thumbs/失去原图.png.large.thumb.jpg", "花/.thumbs/原本就有.jpg", "其他/春.png.large.thumb.jpg", "根.jpg.large.thumb.jpg", "花/.thumbs/v2/根.jpg.large.thumb.jpg"}
	duplicates := []string{"花/.thumbs/春.png.large.thumb.jpg", "花/.thumbs/v2/春.png.large.thumb.jpg", "嵌套/.THUMBS/WEB.webp.small.thumb.jpeg", ".thumbs/根.jpg.thumb.jpg"}
	for _, group := range [][]string{originals, extras, duplicates} {
		for _, rel := range group {
			name := filepath.Join(dir, rel)
			if err := os.MkdirAll(filepath.Dir(name), 0700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(name, []byte{0xff, 0xd8, 0xff}, 0600); err != nil {
				t.Fatal(err)
			}
		}
	}
	scan := func() *galleryFolderIndex {
		index, err := scanGalleryFolder(context.Background(), galleryFolderEntry{Path: dir, ID: galleryFolderID(dir)})
		if err != nil {
			t.Fatal(err)
		}
		return index
	}
	index := scan()
	if index.skippedPreviews != len(duplicates) || len(index.items) != len(originals)+len(extras) || len(index.paths) != len(index.items) {
		t.Fatalf("unexpected totals %d/%d/%d", index.skippedPreviews, len(index.items), len(index.paths))
	}
	for _, rel := range append(originals, extras...) {
		if index.paths[galleryFolderID(rel)] == "" {
			t.Errorf("missing %s", rel)
		}
	}
	for _, rel := range duplicates {
		if index.paths[galleryFolderID(rel)] != "" {
			t.Errorf("preview still indexed %s", rel)
		}
		if _, err := os.Stat(filepath.Join(dir, rel)); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Rename(filepath.Join(dir, "花/春.png"), filepath.Join(dir, "花/春2.png")); err != nil {
		t.Fatal(err)
	}
	if next := scan(); next.skippedPreviews != len(duplicates)-2 {
		t.Error("rescan lost unpaired previews")
	}
}
