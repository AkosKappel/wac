package db_service

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net"
	"os"
	"strconv"
	"testing"
	"time"
)

type testDocument struct {
	Id string `bson:"id"`
}

// Needs a real MongoDB, see newIntegrationEngine in the ambulance_wl package.
func TestFindDocumentsReportsALostConnection(t *testing.T) {
	if os.Getenv("AMBULANCE_API_MONGODB_PASSWORD") == "" {
		t.Skip("set AMBULANCE_API_MONGODB_* to run the MongoDB integration test")
	}
	config := MongoServiceConfig{
		DbName:     "ambulance-test",
		Collection: fmt.Sprintf("test-%d", time.Now().UnixNano()),
	}
	direct := NewMongoService[testDocument](config)
	defer direct.Disconnect(context.Background())
	// more than the 101 documents of the first batch
	const count = 150
	for i := range count {
		id := strconv.Itoa(i)
		if err := direct.CreateDocument(t.Context(), id, &testDocument{Id: id}); err != nil {
			t.Fatal(err)
		}
	}
	documents, err := direct.FindDocuments(t.Context())
	if err != nil || len(documents) != count {
		t.Fatalf("got %d documents and error %v, want %d", len(documents), err, count)
	}

	config.ServerHost = "127.0.0.1"
	config.ServerPort = proxyWithoutGetMore(t)
	broken := NewMongoService[testDocument](config)
	defer broken.Disconnect(context.Background())
	if documents, err := broken.FindDocuments(t.Context()); err == nil {
		t.Fatalf("got %d of %d documents and no error", len(documents), count)
	}
}

// proxyWithoutGetMore forwards to the test database, but drops a connection that asks for
// the next batch of a list. It returns the proxy's port.
func proxyWithoutGetMore(t *testing.T) int {
	host, port := os.Getenv("AMBULANCE_API_MONGODB_HOST"), os.Getenv("AMBULANCE_API_MONGODB_PORT")
	if host == "" {
		host = "localhost"
	}
	if port == "" {
		port = "27017"
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	go func() {
		for {
			client, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer client.Close()
				server, err := net.Dial("tcp", net.JoinHostPort(host, port))
				if err != nil {
					return
				}
				defer server.Close()
				go io.Copy(client, server)
				buffer := make([]byte, 64*1024)
				for {
					n, err := client.Read(buffer)
					if err != nil || bytes.Contains(buffer[:n], []byte("getMore")) {
						return
					}
					if _, err := server.Write(buffer[:n]); err != nil {
						return
					}
				}
			}()
		}
	}()
	return listener.Addr().(*net.TCPAddr).Port
}
