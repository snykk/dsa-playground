// Pollard's Rho (Go)
//
// A non-trivial factor of a composite n in about sqrt(p) steps, where p is its smallest prime
// factor: about n^(1/4) at worst, against sqrt(n) for trial division. The sequence
// x -> x^2 + c mod n repeats modulo the unknown p long before it repeats modulo n, and the gcd of
// n and the difference of two values that are equal modulo p shows the factor.
//
//   - RhoAttempt: one run with one constant c. Brent's search for the repeat, with the
//     differences multiplied together so that one gcd covers a whole batch. Returns n when this
//     c fails.
//   - PollardsRho: a factor of a composite n. Nothing is random: the start value is 2, c is
//     1, 2, 3, ..., and a batch is 128 differences, so Python and C++ return the same factor.
//   - IsPrime: the Miller-Rabin test with the first twelve primes as bases, exact for every
//     uint64.
//   - PrimeFactors and Factorize: divide the small primes out, then split with PollardsRho until
//     every part is prime.
//
// n is any uint64. Squares and products come from bits.Mul64, the sum x^2 + c from bits.Add64 and
// the remainder from bits.Rem64: none of them can wrap around.
//
// Invalid input returns an error wrapping ErrTooSmall, ErrPrime or ErrBatch.
package main

import (
	"errors"
	"fmt"
	"math"
	"math/bits"
	"slices"
)

const (
	// Start is the first value of every sequence.
	Start = 2
	// Batch is how many differences PollardsRho multiplies together before one gcd.
	Batch = 128
)

var (
	// ErrTooSmall is returned for n < 2, or n = 0 when factorizing.
	ErrTooSmall = errors.New("n is too small")
	// ErrPrime is returned by PollardsRho for a prime n.
	ErrPrime = errors.New("a prime has no non-trivial factor")
	// ErrBatch is returned by RhoAttempt for a batch of 0.
	ErrBatch = errors.New("the batch must be at least 1")
)

var smallPrimes = [...]uint64{2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37}

// Factor is one prime factor and its exponent.
type Factor struct {
	Prime uint64
	Exp   int
}

// MulMod returns a*b mod m for any 64-bit values, m >= 1.
func MulMod(a, b, m uint64) uint64 {
	hi, lo := bits.Mul64(a, b)
	return bits.Rem64(hi, lo, m)
}

// PowMod returns base^exp mod m for m >= 1 by square and multiply.
func PowMod(base, exp, m uint64) uint64 {
	result := 1 % m
	base %= m
	for exp > 0 {
		if exp&1 == 1 {
			result = MulMod(result, base, m)
		}
		base = MulMod(base, base, m)
		exp >>= 1
	}
	return result
}

// Step returns the next value of the sequence, x^2 + c mod n. The carry of the sum goes into the
// high word, so the sum is exact too.
func Step(x, c, n uint64) uint64 {
	hi, lo := bits.Mul64(x, x)
	lo, carry := bits.Add64(lo, c, 0)
	return bits.Rem64(hi+carry, lo, n)
}

// distance returns |a - b|, which unsigned subtraction alone does not give.
func distance(a, b uint64) uint64 {
	if a > b {
		return a - b
	}
	return b - a
}

func gcd(a, b uint64) uint64 {
	for b != 0 {
		a, b = b, a%b
	}
	return a
}

// isWitness reports whether base a proves n composite, for an odd n with n - 1 = d * 2^r and d
// odd.
func isWitness(a, n, d uint64, r int) bool {
	x := PowMod(a, d, n)
	if x == 1 || x == n-1 {
		return false
	}
	for i := 0; i < r-1; i++ {
		x = MulMod(x, x, n)
		if x == n-1 {
			return false
		}
	}
	return true
}

// IsPrime reports whether n is prime, exact for the whole 64-bit range. Time: O(log n)
// multiplications.
func IsPrime(n uint64) bool {
	if n < 2 {
		return false
	}
	for _, p := range smallPrimes {
		if n%p == 0 {
			return n == p
		}
	}
	d, r := n-1, 0
	for d%2 == 0 {
		d /= 2
		r++
	}
	for _, a := range smallPrimes {
		if isWitness(a, n, d, r) {
			return false
		}
	}
	return true
}

// RhoAttempt runs x -> x^2 + c mod n from Start until a gcd with n is not 1, and returns that
// gcd: a non-trivial factor of n, or n itself when this c fails (always, for a prime n). It
// fails with ErrTooSmall for n < 2 and ErrBatch for batch < 1.
func RhoAttempt(n, c, batch uint64) (uint64, error) {
	if n < 2 {
		return 0, fmt.Errorf("%w: it must be at least 2, got %d", ErrTooSmall, n)
	}
	if batch < 1 {
		return 0, fmt.Errorf("%w: got %d", ErrBatch, batch)
	}
	return rhoAttempt(n, c, batch), nil
}

func rhoAttempt(n, c, batch uint64) uint64 {
	y := uint64(Start) % n
	saved, batchStart := y, y
	product, g := uint64(1), uint64(1)
	for length := uint64(1); g == 1; length *= 2 {
		saved = y
		for i := uint64(0); i < length; i++ { // distances that need no check
			y = Step(y, c, n)
		}
		for done := uint64(0); done < length && g == 1; {
			batchStart = y
			size := min(batch, length-done)
			for i := uint64(0); i < size; i++ {
				y = Step(y, c, n)
				product = MulMod(product, distance(saved, y), n)
			}
			g = gcd(product, n)
			done += size
		}
	}
	if g == n {
		// The batch caught every prime of n at once. Walk it again with a gcd per step, which
		// stops at the first difference that shares anything with n.
		y, g = batchStart, 1
		for g == 1 {
			y = Step(y, c, n)
			g = gcd(distance(saved, y), n)
		}
	}
	return g
}

// findFactor returns a non-trivial factor of n, which must be composite: for a prime this would
// never end.
func findFactor(n uint64) uint64 {
	if n%2 == 0 {
		return 2
	}
	for c := uint64(1); ; c++ {
		if g := rhoAttempt(n, c, Batch); g != n {
			return g
		}
	}
}

// PollardsRho returns a non-trivial factor d of a composite n, 1 < d < n; 2 for an even n. d need
// not be prime, nor the smallest factor. It fails with ErrTooSmall for n < 2 and ErrPrime for a
// prime n.
func PollardsRho(n uint64) (uint64, error) {
	if n < 2 {
		return 0, fmt.Errorf("%w: it must be at least 2, got %d", ErrTooSmall, n)
	}
	if IsPrime(n) {
		return 0, fmt.Errorf("%w: got %d", ErrPrime, n)
	}
	return findFactor(n), nil
}

// PrimeFactors returns the prime factors of n >= 1 in increasing order, each as often as it
// divides n; PrimeFactors(1) is empty. It fails with ErrTooSmall for n = 0.
func PrimeFactors(n uint64) ([]uint64, error) {
	if n < 1 {
		return nil, fmt.Errorf("%w: it must be at least 1, got %d", ErrTooSmall, n)
	}
	factors := []uint64{}
	for _, p := range smallPrimes {
		for n%p == 0 {
			factors = append(factors, p)
			n /= p
		}
	}
	pending := []uint64{}
	if n > 1 {
		pending = append(pending, n)
	}
	for len(pending) > 0 {
		m := pending[len(pending)-1]
		pending = pending[:len(pending)-1]
		if IsPrime(m) {
			factors = append(factors, m)
		} else {
			d := findFactor(m)
			pending = append(pending, d, m/d)
		}
	}
	slices.Sort(factors)
	return factors, nil
}

// Factorize returns the factorization of n >= 1 as prime and exponent, primes increasing;
// Factorize(1) is empty. It fails with ErrTooSmall for n = 0.
func Factorize(n uint64) ([]Factor, error) {
	primes, err := PrimeFactors(n)
	if err != nil {
		return nil, err
	}
	factors := []Factor{}
	for _, p := range primes {
		if last := len(factors) - 1; last >= 0 && factors[last].Prime == p {
			factors[last].Exp++
		} else {
			factors = append(factors, Factor{p, 1})
		}
	}
	return factors, nil
}

func main() {
	first, _ := RhoAttempt(8051, 1, Batch)
	d, _ := PollardsRho(8051)
	fmt.Printf("RhoAttempt(8051, 1, %d) = %d\nPollardsRho(8051) = %d\n", Batch, first, d)
	failed, _ := RhoAttempt(25, 1, Batch)
	d, _ = PollardsRho(25)
	fmt.Printf("PollardsRho(25) = %d  (c = 1 gives %d and fails)\n", d, failed)
	for _, n := range []uint64{360, math.MaxUint64, 4294967279 * 4294967291} {
		factors, _ := Factorize(n)
		fmt.Printf("Factorize(%d) = %v\n", n, factors)
	}
	_, err := PollardsRho(97)
	fmt.Println("PollardsRho(97):", err)
}
