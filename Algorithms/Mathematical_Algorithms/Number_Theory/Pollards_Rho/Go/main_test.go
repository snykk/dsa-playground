package main

import (
	"errors"
	"math"
	"math/big"
	"math/rand"
	"slices"
	"testing"
)

type rhoCase struct{ n, want uint64 }

type attemptCase struct{ n, c, batch, want uint64 }

type factorsCase struct {
	n    uint64
	want []uint64
}

// The same inputs and results are in the Python and C++ tests.
// --- pinned cases, computed by the Python code ---
var pinnedRho = []rhoCase{
	{4, 2},
	{9, 3},
	{15, 3},
	{25, 5},
	{35, 5},
	{49, 7},
	{121, 11},
	{1681, 41},
	{8051, 97},
	{6683, 163},
	{12533, 83},
	{10403, 101},
	{42319, 419},
	{56052361, 211},
	{9223372036854775808, 2},
	{3215031751, 151},
	{1000000016000000063, 1000000009},
	{18446743979220271189, 4294967291},
	{18446744030759878681, 4294967291},
	{3825123056546413051, 149491},
	{1152921515344265237, 1073741827},
	{95490941371103, 2152781779},
	{18446744073709551615, 3},
}

var pinnedAttempts = []attemptCase{
	{25, 1, 128, 25},
	{25, 2, 128, 5},
	{8051, 1, 4, 97},
	{6683, 1, 1, 163},
	{6683, 1, 128, 163},
	{12533, 1, 4, 12533},
	{12533, 2, 4, 83},
	{1309, 1, 1, 7},
	{1309, 1, 4, 77},
	{95490941371103, 1, 64, 52903},
	{97, 1, 128, 97},
	{2, 1, 1, 2},
	{3, 1, 1, 3},
	{15, 1, 128, 3},
	{104060401, 1, 128, 101},
	{18446744073709551615, 1, 128, 3},
	{18446744073709551615, 1, 1, 3},
	{18446744073709551615, 18446744073709551615, 128, 15},
	{18446744030759878681, 18446744073709551614, 64, 4294967291},
}

var pinnedFactors = []factorsCase{
	{1, []uint64{}},
	{2, []uint64{2}},
	{97, []uint64{97}},
	{360, []uint64{2, 2, 2, 3, 3, 5}},
	{1681, []uint64{41, 41}},
	{8051, []uint64{83, 97}},
	{104060401, []uint64{101, 101, 101, 101}},
	{56052361, []uint64{211, 421, 631}},
	{1234567890, []uint64{2, 3, 3, 5, 3607, 3803}},
	{614889782588491410, []uint64{2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47}},
	{1721344, []uint64{2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 41, 41}},
	{550329031716248441, []uint64{41, 41, 41, 41, 41, 41, 41, 41, 41, 41, 41}},
	{3825123056546413051, []uint64{149491, 747451, 34233211}},
	{18446743979220271189, []uint64{4294967279, 4294967291}},
	{18446744030759878681, []uint64{4294967291, 4294967291}},
	{18446744073709551557, []uint64{18446744073709551557}},
	{18446744073709551615, []uint64{3, 5, 17, 257, 641, 65537, 6700417}},
}

// --- end of the pinned cases ---

func mustFactor(t *testing.T, n uint64) uint64 {
	t.Helper()
	d, err := PollardsRho(n)
	if err != nil || d <= 1 || d >= n || n%d != 0 {
		t.Fatalf("PollardsRho(%d) = %d, %v: not a non-trivial factor", n, d, err)
	}
	return d
}

func mustPrimes(t *testing.T, n uint64, want []uint64) {
	t.Helper()
	got, err := PrimeFactors(n)
	if err != nil || !slices.Equal(got, want) {
		t.Fatalf("PrimeFactors(%d) = %v, %v, want %v", n, got, err, want)
	}
}

func mustAttempt(t *testing.T, n, c, batch uint64) uint64 {
	t.Helper()
	g, err := RhoAttempt(n, c, batch)
	if err != nil {
		t.Fatalf("RhoAttempt(%d, %d, %d): %v", n, c, batch, err)
	}
	return g
}

// randomPrime returns a random prime with exactly this many bits, by math/big's own test.
func randomPrime(rng *rand.Rand, bits int) uint64 {
	low := uint64(1) << (bits - 1)
	for {
		p := (low + rng.Uint64()%low) | 1
		if new(big.Int).SetUint64(p).ProbablyPrime(0) { // exact below 2^64
			return p
		}
	}
}

func TestPinnedValues(t *testing.T) {
	for _, c := range pinnedRho {
		if got := mustFactor(t, c.n); got != c.want {
			t.Errorf("PollardsRho(%d) = %d, want %d", c.n, got, c.want)
		}
	}
	for _, c := range pinnedAttempts {
		if got := mustAttempt(t, c.n, c.c, c.batch); got != c.want {
			t.Errorf("RhoAttempt(%d, %d, %d) = %d, want %d", c.n, c.c, c.batch, got, c.want)
		}
	}
	for _, c := range pinnedFactors {
		mustPrimes(t, c.n, c.want)
	}
}

func TestEveryNUpTo200000(t *testing.T) {
	const limit = 200000
	spf := make([]uint64, limit+1)
	for p := uint64(2); p <= limit; p++ {
		if spf[p] != 0 {
			continue
		}
		for m := p; m <= limit; m += p {
			if spf[m] == 0 {
				spf[m] = p
			}
		}
	}
	for n := uint64(1); n <= limit; n++ {
		want := []uint64{}
		for m := n; m > 1; m /= spf[m] {
			want = append(want, spf[m])
		}
		mustPrimes(t, n, want)
		if IsPrime(n) != (len(want) == 1) {
			t.Fatalf("IsPrime(%d) = %v", n, IsPrime(n))
		}
		if len(want) > 1 {
			mustFactor(t, n)
		}
	}
}

func TestFactorize(t *testing.T) {
	cases := map[uint64][]Factor{
		1:              {},
		360:            {{2, 3}, {3, 2}, {5, 1}},
		1 << 63:        {{2, 63}},
		math.MaxUint64: {{3, 1}, {5, 1}, {17, 1}, {257, 1}, {641, 1}, {65537, 1}, {6700417, 1}},
	}
	for n, want := range cases {
		if got, err := Factorize(n); err != nil || got == nil || !slices.Equal(got, want) {
			t.Errorf("Factorize(%d) = %v, %v, want %v", n, got, err, want)
		}
	}
}

func TestEvenNumbersGiveTwo(t *testing.T) {
	for _, n := range []uint64{4, 6, 8, 1 << 32, 1 << 63, math.MaxUint64 - 1} {
		if d := mustFactor(t, n); d != 2 {
			t.Errorf("PollardsRho(%d) = %d, want 2", n, d)
		}
	}
}

func TestPrimesAreRefused(t *testing.T) {
	// Without the test first, the loop over c would never end.
	for _, p := range []uint64{2, 3, 5, 37, 41, 97, 65537, 4294967291, 1<<61 - 1, math.MaxUint64 - 58} {
		if d, err := PollardsRho(p); !errors.Is(err, ErrPrime) || d != 0 {
			t.Errorf("PollardsRho(%d) = %d, %v, want ErrPrime", p, d, err)
		}
		mustPrimes(t, p, []uint64{p})
	}
	for _, p := range []uint64{2, 3, 5, 7, 41, 97, 65537} {
		for c := uint64(0); c < 12; c++ {
			if g := mustAttempt(t, p, c, Batch); g != p {
				t.Errorf("RhoAttempt(%d, %d) = %d, want %d", p, c, g, p)
			}
		}
	}
}

func TestPrimePowers(t *testing.T) {
	for _, p := range []uint64{3, 5, 7, 41, 43, 97, 101, 65537, 4294967291} {
		power := p
		for k := 2; power <= math.MaxUint64/p; k++ {
			power *= p
			mustFactor(t, power)
			if got, _ := Factorize(power); !slices.Equal(got, []Factor{{p, k}}) {
				t.Errorf("Factorize(%d^%d) = %v", p, k, got)
			}
		}
	}
}

func TestErrors(t *testing.T) {
	for _, n := range []uint64{0, 1} {
		if _, err := PollardsRho(n); !errors.Is(err, ErrTooSmall) {
			t.Errorf("PollardsRho(%d): %v, want ErrTooSmall", n, err)
		}
		if _, err := RhoAttempt(n, 1, Batch); !errors.Is(err, ErrTooSmall) {
			t.Errorf("RhoAttempt(%d): %v, want ErrTooSmall", n, err)
		}
	}
	if _, err := RhoAttempt(8051, 1, 0); !errors.Is(err, ErrBatch) {
		t.Errorf("batch 0: %v, want ErrBatch", err)
	}
	if _, err := PrimeFactors(0); !errors.Is(err, ErrTooSmall) {
		t.Errorf("PrimeFactors(0): %v, want ErrTooSmall", err)
	}
	if _, err := Factorize(0); !errors.Is(err, ErrTooSmall) {
		t.Errorf("Factorize(0): %v, want ErrTooSmall", err)
	}
}

func TestIsPrimeAgainstMathBig(t *testing.T) {
	rng := rand.New(rand.NewSource(64))
	numbers := []uint64{0, 1, 4, 9, 561, 3215031751, 3825123056546413051, math.MaxUint64, math.MaxUint64 - 58}
	for i := 0; i < 5000; i++ {
		numbers = append(numbers, rng.Uint64()|1)
	}
	for _, n := range numbers {
		if want := new(big.Int).SetUint64(n).ProbablyPrime(0); IsPrime(n) != want {
			t.Errorf("IsPrime(%d) = %v, want %v", n, !want, want)
		}
	}
}

func TestStepAgainstMathBig(t *testing.T) {
	const n = math.MaxUint64
	// (n-1)^2 + (n-1) = 0 modulo n; in 64 bits it would wrap modulo 2^64.
	if got := Step(n-1, n-1, n); got != 0 {
		t.Errorf("Step(n-1, n-1, n) = %d, want 0", got)
	}
	rng := rand.New(rand.NewSource(128))
	for i := 0; i < 5000; i++ {
		m := rng.Uint64() | 1<<63
		x, c := rng.Uint64()%m, rng.Uint64()
		if i%4 == 0 {
			x, c = m-1-uint64(i), math.MaxUint64-uint64(i)
		}
		want := new(big.Int).SetUint64(x)
		want.Mul(want, want).Add(want, new(big.Int).SetUint64(c)).Mod(want, new(big.Int).SetUint64(m))
		if got := Step(x, c, m); got != want.Uint64() {
			t.Fatalf("Step(%d, %d, %d) = %d, want %d", x, c, m, got, want)
		}
	}
	// A batch far beyond any round must not wrap the count of steps either.
	if got := mustAttempt(t, 8051, 1, math.MaxUint64); got != 97 {
		t.Errorf("RhoAttempt with the largest batch = %d, want 97", got)
	}
}

func TestSomeConstantAlwaysWorks(t *testing.T) {
	// Modulo p the constant p - 2 gives 2, 2, 2, ...: see the README. 25 is the exception.
	for c, want := range map[uint64]uint64{1: 25, 2: 5, 3: 25} {
		if got := mustAttempt(t, 25, c, Batch); got != want {
			t.Errorf("RhoAttempt(25, %d) = %d, want %d", c, got, want)
		}
	}
	for n := uint64(9); n <= 20000; n += 2 {
		if n == 25 || IsPrime(n) {
			continue
		}
		primes, _ := PrimeFactors(n)
		if mustAttempt(t, n, primes[0]-2, Batch) == n {
			t.Errorf("c = p - 2 fails for %d", n)
		}
	}
}

func TestTwo32BitPrimes(t *testing.T) {
	rng := rand.New(rand.NewSource(20270101))
	check := func(p, q uint64) {
		mustPrimes(t, p*q, []uint64{min(p, q), max(p, q)})
		mustFactor(t, p*q)
	}
	for i := 0; i < 120; i++ {
		check(randomPrime(rng, 32), randomPrime(rng, 32))
	}
	for i := 0; i < 40; i++ {
		p := randomPrime(rng, 32)
		check(p, p)
		p = randomPrime(rng, 31)
		q := p + 2
		for !IsPrime(q) {
			q += 2
		}
		check(p, q)
	}
}

func TestCarmichaelNumbers(t *testing.T) {
	// (6k + 1)(12k + 1)(18k + 1) is a Carmichael number when all three are prime.
	found := 0
	for k := uint64(1); k < 5000; k++ {
		a, b, c := 6*k+1, 12*k+1, 18*k+1
		if IsPrime(a) && IsPrime(b) && IsPrime(c) {
			mustPrimes(t, a*b*c, []uint64{a, b, c})
			mustFactor(t, a*b*c)
			found++
		}
	}
	if found <= 50 {
		t.Errorf("only %d Carmichael numbers", found)
	}
}

func TestRandom64BitNumbers(t *testing.T) {
	rng := rand.New(rand.NewSource(20270103))
	for i := 0; i < 2000; i++ {
		n := max(rng.Uint64(), 2)
		factors, err := PrimeFactors(n)
		if err != nil || !slices.IsSorted(factors) {
			t.Fatalf("PrimeFactors(%d) = %v, %v", n, factors, err)
		}
		product := big.NewInt(1)
		for _, p := range factors {
			f := new(big.Int).SetUint64(p)
			if !f.ProbablyPrime(0) {
				t.Fatalf("%d of %d is not prime", p, n)
			}
			product.Mul(product, f)
		}
		if product.Cmp(new(big.Int).SetUint64(n)) != 0 {
			t.Fatalf("the factors of %d multiply to %v", n, product)
		}
	}
}
