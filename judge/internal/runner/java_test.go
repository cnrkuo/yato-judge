package runner_test

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

// javaBench is a jailBench with a memory cgroup, without which the JVM cannot start.
func javaBench(t *testing.T) *bench {
	t.Helper()
	b := jailBench(t)
	if b.settings.MemoryCgroup == nil {
		t.Skip("Java needs a memory cgroup")
	}
	return b
}

// javaMain is a program whose main method has body.
func javaMain(body string) string {
	return "import java.util.*;\npublic class Main {\n  public static void main(String[] args) throws Exception {\n" + body + "\n  }\n}\n"
}

// javaTask is one testcase, with a time limit that leaves slow machines room.
func (b *bench) javaTask(code, input, output string) judge.Task {
	task := b.task("java", code, []io{{input, output}})
	task.TimeLimitMs = 5000
	return task
}

func TestCheckToolchain_Java_Passes(t *testing.T) {
	for _, language := range []string{"java", "java25"} {
		if err := javaBench(t).runner().CheckToolchain(language); err != nil {
			t.Errorf("%s: %v", language, err)
		}
	}
}

func TestCheckToolchain_JavaWithoutAMemoryCgroup_Fails(t *testing.T) {
	for _, language := range []string{"java", "java25"} {
		b := jailBench(t)
		b.settings.MemoryCgroup = nil
		// The address-space limit that stands in for the cgroup is too small for a JVM.
		if err := b.runner().CheckToolchain(language); err == nil {
			t.Errorf("%s passed the probe without a memory cgroup", language)
		}
	}
}

const busyJava = `import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.*;

public class Main {
  record Point(int x, int y) {}
  static int depth(int n) { return n == 0 ? 0 : depth(n - 1) + 1; }
  public static void main(String[] args) throws Exception {
    Scanner in = new Scanner(System.in);
    long sum = in.nextLong() + in.nextLong();
    int[] big = new int[16 << 20];
    Arrays.fill(big, 1);
    ExecutorService pool = Executors.newFixedThreadPool(4);
    Future<Integer> depth = pool.submit(() -> depth(5000));
    if (depth.get() != 5000) throw new AssertionError();
    pool.shutdown();
    new SecureRandom().nextInt();
    UUID.randomUUID();
    System.nanoTime();
    System.gc();
    long odd = IntStream.range(0, 1000).parallel().filter(i -> i % 2 == 1).count();
    Map<Point, String> seen = new HashMap<>(Map.of(new Point(1, 2), "p"));
    if (odd != 500 || big[12345] != 1 || !seen.containsKey(new Point(1, 2))) throw new AssertionError();
    System.err.println("noise");
    System.out.println(sum);
  }
}
`

const deepJava = `public class Main {
  static int depth(int n) { return n == 0 ? 0 : depth(n - 1) + 1; }
  public static void main(String[] args) { System.out.println(depth(500000)); }
}
`

const helpersJava = `interface Shape { int area(); }
class Square implements Shape {
  class Side { int length = 3; }
  public int area() { return new Side().length * new Side().length; }
}
public class Main {
  public static void main(String[] args) {
    Shape shape = new Square();
    System.out.println(shape.area());
  }
}
`

// keep is Java code that keeps megabytes arrays of 1 MB in kept, each page touched.
func keep(megabytes int) string {
	return fmt.Sprintf(`    int[][] kept = new int[%d][];
    for (int i = 0; i < kept.length; i++) { kept[i] = new int[1 << 18]; Arrays.fill(kept[i], 1); }
`, megabytes)
}

// startThreads is Java code that starts more threads than a program may have.
const startThreads = `    for (int i = 0; i < 100; i++) {
      new Thread(() -> { try { Thread.sleep(1000); } catch (InterruptedException e) {} }).start();
    }`

func TestJudge_Java_Program_GetsTheVerdictItWouldInOtherLanguages(t *testing.T) {
	b := javaBench(t)
	const addOne = `    System.out.println(new Scanner(System.in).nextInt() + 1);`
	for name, c := range map[string]struct {
		code, input, output string
		memoryLimitMb       int64
		want                judge.Verdict
	}{
		"threads, clock, randomness and memory": {busyJava, "1 2\n", "3\n", 256, judge.Accepted},
		"deep recursion":                        {deepJava, "", "500000\n", 256, judge.Accepted},
		"UTF-8":                                 {javaMain(`    System.out.println("中文" + new Scanner(System.in).next());`), "測試\n", "中文測試\n", 256, judge.Accepted},
		"uncaught exception":                    {javaMain(`    System.out.println(args[0]);`), "", "", 256, judge.RuntimeError},
		// Left to itself, the heap would grow past the limit instead of collecting the garbage.
		"100 MB kept, and garbage": {javaMain(keep(100) + `    long sum = 0;
    for (int i = 0; i < 3000000; i++) {
      int[] garbage = new int[256];
      garbage[i & 255] = i;
      sum += garbage[i & 255];
      if (i % 30000 == 0) kept[i / 30000] = new int[1 << 18];
    }
    System.out.println(sum > 0 ? kept.length : 0);`), "", "100\n", 256, judge.Accepted},
		"one array past the limit": {javaMain(`    System.out.println(new int[300000000].length);`), "", "", 256, judge.MemoryLimitExceeded},
		"growing past the limit":   {javaMain(`    List<int[]> all = new ArrayList<>(); while (true) all.add(new int[1 << 18]);`), "", "", 256, judge.MemoryLimitExceeded},
		"600 MB kept within 1 GB":  {javaMain(keep(600) + `    System.out.println(kept.length);`), "", "600\n", 1024, judge.Accepted},
		// One array must fit in one generation of the heap.
		"one array of 160 MB":         {javaMain(`    System.out.println(new long[20000000].length);`), "", "20000000\n", 256, judge.Accepted},
		"one array of 12 MB in 64 MB": {javaMain(`    System.out.println(new int[3000000].length);`), "", "3000000\n", 64, judge.Accepted},
		"a small program in 64 MB":    {javaMain(addOne), "2\n", "3\n", 64, judge.Accepted},
		"a small program in 32 MB":    {javaMain(addOne), "2\n", "3\n", 32, judge.MemoryLimitExceeded},
		"helper classes beside Main":  {helpersJava, "", "9\n", 256, judge.Accepted},
		"more threads than allowed":   {javaMain(startThreads), "", "", 256, judge.RuntimeError},
		// The JVM warns about the thread, which must not end up in the output.
		"a thread refused, and caught": {javaMain("    try {\n" + startThreads + "\n    } catch (OutOfMemoryError e) {}\n    System.out.println(3);"), "", "3\n", 256, judge.Accepted},
	} {
		t.Run(name, func(t *testing.T) {
			task := b.javaTask(c.code, c.input, c.output)
			task.MemoryLimitKb = c.memoryLimitMb * 1024
			if report := b.judge(task); !slices.Equal(verdicts(report), []judge.Verdict{c.want}) {
				t.Errorf("report %+v, want %v", report, c.want)
			}
		})
	}
}

func TestJudge_Java25_RunsProgramsAndReadsItsMemoryLikeJava21(t *testing.T) {
	b := javaBench(t)
	const addOne = `    System.out.println(new Scanner(System.in).nextInt() + 1);`
	for name, c := range map[string]struct {
		code, input, output string
		memoryLimitMb       int64
		want                judge.Verdict
	}{
		"accepted":                 {javaMain(addOne), "2\n", "3\n", 256, judge.Accepted},
		"one array past the limit": {javaMain(`    System.out.println(new int[300000000].length);`), "", "", 256, judge.MemoryLimitExceeded},
		"a small program in 32 MB": {javaMain(addOne), "2\n", "3\n", 32, judge.MemoryLimitExceeded},
	} {
		t.Run(name, func(t *testing.T) {
			task := b.task("java25", c.code, []io{{c.input, c.output}})
			task.TimeLimitMs, task.MemoryLimitKb = 5000, c.memoryLimitMb*1024
			if report := b.judge(task); !slices.Equal(verdicts(report), []judge.Verdict{c.want}) {
				t.Errorf("report %+v, want %v", report, c.want)
			}
		})
	}
}

func TestJudge_Java25_ClassNotCalledMain_IsACompileErrorWithAHint(t *testing.T) {
	b := javaBench(t)
	const hint = "Your code is saved as Main.java: name the class with the main method Main, make no other class public, and leave out any package line."
	task := b.task("java25", "public class Solution { public static void main(String[] args) {} }", []io{{"", ""}})
	task.TimeLimitMs = 5000
	report := b.judge(task)
	if report.Verdict == nil || *report.Verdict != judge.CompileError || !strings.HasSuffix(report.CompileMessage, hint) {
		t.Errorf("report %+v, want a compile error with hint", report)
	}
}

func TestJudge_Java_ClassNotCalledMain_IsACompileErrorWithAHint(t *testing.T) {
	b := javaBench(t)
	const hint = "Your code is saved as Main.java: name the class with the main method Main, make no other class public, and leave out any package line."
	for name, c := range map[string]struct {
		code     string
		wantHint bool
	}{
		"public class of another name": {"public class Solution { public static void main(String[] args) {} }", true},
		"class of another name":        {"class Solution { public static void main(String[] args) {} }", true},
		"second public class":          {javaMain("") + "public class Helper {}\n", true},
		"package line":                 {"package homework;\n" + javaMain(""), true},
		"syntax error":                 {javaMain("    int x = ;"), false},
	} {
		t.Run(name, func(t *testing.T) {
			report := b.judge(b.javaTask(c.code, "", ""))
			if report.Verdict == nil || *report.Verdict != judge.CompileError || strings.HasSuffix(report.CompileMessage, hint) != c.wantHint {
				t.Errorf("report %+v, want a compile error with hint %v", report, c.wantHint)
			}
		})
	}
}

func TestJudge_Java_HeapFlagInTheCommand_Wins(t *testing.T) {
	b := javaBench(t)
	spec := b.config.Languages["java"]
	spec.Run = slices.Insert(slices.Clone(spec.Run), 1, "-Xmx32m")
	b.config.Languages["java"] = spec
	report := b.judge(b.javaTask(javaMain(`    System.out.println(Runtime.getRuntime().maxMemory() <= 32 << 20);`), "", "true\n"))
	if !slices.Equal(verdicts(report), []judge.Verdict{judge.Accepted}) {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_Java_Interactive(t *testing.T) {
	b := javaBench(t)
	for name, c := range map[string]struct {
		body string
		want judge.Verdict
	}{
		// System.out needs no flush.
		"println": {`    Scanner in = new Scanner(System.in);
    int low = 1, high = 1000000;
    while (true) {
      int mid = (low + high) / 2;
      System.out.println("? " + mid);
      String answer = in.next();
      if (answer.equals("=")) { System.out.println("! " + mid); return; }
      if (answer.equals(">")) low = mid + 1; else high = mid - 1;
    }`, judge.Accepted},
		// The JVM's own message about it must not reach the interactor.
		"out of memory": {`    System.out.println(new int[300000000].length);`, judge.MemoryLimitExceeded},
		// As for any program that crashes before it answers.
		"more threads than allowed": {startThreads, judge.PresentationError},
	} {
		t.Run(name, func(t *testing.T) {
			task := b.interactiveTask(javaMain(c.body))
			task.Language, task.TimeLimitMs = "java", 5000
			if got := verdicts(b.judge(task)); !slices.Equal(got, []judge.Verdict{c.want}) {
				t.Errorf("verdicts %v, want %v", got, c.want)
			}
		})
	}
}
