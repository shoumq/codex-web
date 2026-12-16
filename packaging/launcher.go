// Relay's Finder entry point. Run only the interpreter installed inside this app.
package main

import (
	"fmt"
	"os"
	"path/filepath"
	"syscall"
)

func main() {
	self, err := os.Executable()
	if err != nil {
		panic(err)
	}
	bin := filepath.Dir(self)
	home := filepath.Join(bin, "..", "Resources", "python")
	python := filepath.Join(bin, "python3.13")
	for _, name := range []string{"PYTHONPATH", "PYTHONSTARTUP", "PYTHONUSERBASE", "PYTHONINSPECT", "PYTHONEXECUTABLE", "__PYVENV_LAUNCHER__"} {
		os.Unsetenv(name)
	}
	os.Setenv("PYTHONHOME", home)
	if err := os.Chdir(home); err != nil {
		panic(err)
	}
	if err := syscall.Exec(python, []string{python, "-B", "-P", "-s", "-X", "utf8", "-m", "desktop"}, os.Environ()); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
