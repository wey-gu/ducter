//go:build !unix

package main

// profileOnAsk needs a signal this system doesn't have.
func profileOnAsk(string, func() string) {}
