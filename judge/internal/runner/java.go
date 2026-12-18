// What Java needs beyond its commands in the configuration. These rules go
// by the language id, whatever commands a config file gives it.
package runner

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
	"github.com/cnrkuo/yato-judge/judge/internal/sandbox"
)

const (
	// javaLanguage and java25Language are the Java ids in the API contract.
	javaLanguage   = "java"
	java25Language = "java25"
	// javaOutOfMemoryExit is the JVM's exit status under -XX:+ExitOnOutOfMemoryError.
	javaOutOfMemoryExit = 3
	// javaOwnMemoryMb is what the JVM itself uses beside the heap: its code,
	// the compiled program, stacks and the collector's tables.
	javaOwnMemoryMb = 48
	// javaLeastHeapMb still runs small programs, in problems with small limits.
	javaLeastHeapMb = 16

	javaNameHint = "Your code is saved as Main.java: name the class with the main method Main, " +
		"make no other class public, and leave out any package line."
)

func isJavaLanguage(language string) bool {
	return language == javaLanguage || language == java25Language
}

// javaHeapMb is the largest heap a Java program gets: the JVM needs the rest of the memory limit for itself.
func javaHeapMb(memoryLimitKb int64) int64 {
	return max(javaLeastHeapMb, memoryLimitKb/1024-javaOwnMemoryMb)
}

// programEnvironment is the environment a submission in language runs in.
//
// The JVM cannot see the jail's memory limit. Left alone it lets the heap
// grow with the machine's memory, past the limit, before it collects
// garbage. So it is told, in the variable the java launcher reads options
// from; those on its command line come later and win. A program that needs
// more heap then ends with javaOutOfMemoryExit. The JVM says so on standard
// output, and logs warnings there, unless told otherwise: an interactor or a
// checker would read them as the program's.
func programEnvironment(language string, memoryLimitKb int64) []string {
	if !isJavaLanguage(language) {
		return environment
	}
	options := fmt.Sprintf("-Xmx%dm -XX:+ExitOnOutOfMemoryError -XX:+DisplayVMOutputToStderr -Xlog:disable", javaHeapMb(memoryLimitKb))
	return append(slices.Clone(environment), "JDK_JAVA_OPTIONS="+options)
}

// programResult is how a submission's run ended, with the JVM's
// out-of-memory exit read as a memory limit. The memory is then the limit:
// what the program used is less, as the JVM refused what it asked for.
func programResult(language string, run sandbox.Result, memoryLimitKb int64) sandbox.Result {
	if isJavaLanguage(language) && run.Status == sandbox.Exited && run.ExitCode == javaOutOfMemoryExit {
		run.Status, run.MemoryKb = sandbox.MemoryLimit, memoryLimitKb
	}
	return run
}

// checkMainClass is the build's failure, or the one of a Java program
// without a class Main in box, which would fail every testcase without a
// reason. Either says how to name the class when that is what is wrong.
func checkMainClass(language, box string, failed *failure) *failure {
	if !isJavaLanguage(language) {
		return failed
	}
	if failed == nil {
		if _, err := os.Stat(filepath.Join(box, "Main.class")); err != nil {
			return &failure{judge.CompileError, javaNameHint}
		}
		return nil
	}
	if strings.Contains(failed.message, "should be declared in a file named") {
		return &failure{failed.verdict, strings.TrimRight(failed.message, "\n") + "\n\n" + javaNameHint}
	}
	return failed
}
