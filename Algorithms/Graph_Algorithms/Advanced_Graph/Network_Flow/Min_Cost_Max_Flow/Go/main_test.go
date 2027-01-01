package main

import (
	"errors"
	"math"
	"math/big"
	"reflect"
	"slices"
	"testing"
)

// The pinned cases (between the PINNED markers) were computed by the Python implementation
// (min_cost_max_flow.py): the flow, the cost, the flow on every edge, the rounds and the potentials
// of 42 networks, some at the ends of the 64-bit range. The rest: small networks and invalid input;
// 3,000 random networks against a cycle-cancelling solver written here, with the capacities, the
// conservation and the sign of every reduced cost checked; the counted work; one overflow test per
// place where a result can leave 64 bits; and random networks with huge costs and capacities
// against the results on the small numbers they are multiples of.

const half = int64(1) << 62

type pythonCase struct {
	n, source, sink int
	amount          int64 // -1: the largest flow
	edges           []Edge
	err             error
	result          FlowResult // empty when err is not nil
}

// PINNED (generated from Python)
var pythonCases = []pythonCase{
	{4, 0, 3, -1, []Edge{{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}}, nil, FlowResult{5, 25, []int64{3, 2, 1, 2, 3, 0}, []Round{{[]int{0, 1, 2, 3}, 2, 3}, {[]int{0, 2, 3}, 1, 5}, {[]int{0, 1, 3}, 1, 6}, {[]int{0, 2, 1, 3}, 1, 8}}, []int64{0, 3, 4, 8}}},
	{4, 0, 3, 4, []Edge{{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}}, nil, FlowResult{4, 17, []int64{3, 1, 2, 1, 3, 0}, []Round{{[]int{0, 1, 2, 3}, 2, 3}, {[]int{0, 2, 3}, 1, 5}, {[]int{0, 1, 3}, 1, 6}}, []int64{0, 1, 4, 6}}},
	{4, 0, 3, 0, []Edge{{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}}, nil, FlowResult{0, 0, []int64{0, 0, 0, 0, 0, 0}, []Round{}, []int64{0, 0, 0, 0}}},
	{4, 0, 3, 6, []Edge{{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}}, ErrAmountTooLarge, FlowResult{0, 0, []int64{}, []Round{}, []int64{}}},
	{4, 0, 3, -1, []Edge{{0, 1, 2, 4}, {0, 2, 3, 2}, {1, 2, 2, -3}, {1, 3, 1, 1}, {2, 3, 4, 2}}, nil, FlowResult{5, 20, []int64{2, 3, 1, 1, 4}, []Round{{[]int{0, 1, 2, 3}, 2, 3}, {[]int{0, 2, 3}, 2, 4}, {[]int{0, 2, 1, 3}, 1, 6}}, []int64{0, 5, 2, 6}}},
	{4, 0, 3, 3, []Edge{{0, 1, 2, 4}, {0, 2, 3, 2}, {1, 2, 2, -3}, {1, 3, 1, 1}, {2, 3, 4, 2}}, nil, FlowResult{3, 10, []int64{2, 1, 2, 0, 3}, []Round{{[]int{0, 1, 2, 3}, 2, 3}, {[]int{0, 2, 3}, 1, 4}}, []int64{0, 5, 2, 4}}},
	{5, 0, 4, -1, []Edge{{0, 1, 2, 2}, {1, 2, 3, -4}, {2, 3, 3, 1}, {3, 1, 1, 2}, {3, 4, 2, 1}}, ErrNegativeCycle, FlowResult{0, 0, []int64{}, []Round{}, []int64{}}},
	{6, 0, 5, -1, []Edge{{0, 1, 1, 0}, {0, 2, 1, 0}, {1, 3, 1, 1}, {1, 4, 1, 2}, {2, 3, 1, 2}, {2, 4, 1, 9}, {3, 5, 1, 0}, {4, 5, 1, 0}}, nil, FlowResult{2, 4, []int64{1, 1, 0, 1, 1, 0, 1, 1}, []Round{{[]int{0, 1, 3, 5}, 1, 1}, {[]int{0, 2, 3, 1, 4, 5}, 1, 3}}, []int64{0, 1, 0, 2, 3, 3}}},
	{2, 0, 1, -1, []Edge{}, nil, FlowResult{0, 0, []int64{}, []Round{}, []int64{0, 0}}},
	{4, 0, 3, -1, []Edge{{0, 1, 5, 1}, {3, 2, 5, 1}}, nil, FlowResult{0, 0, []int64{0, 0}, []Round{}, []int64{0, 0, 0, 0}}},
	{2, 0, 0, -1, []Edge{{0, 1, 2, 3}, {1, 0, 2, -3}}, nil, FlowResult{0, 0, []int64{0, 0}, []Round{}, []int64{-3, 0}}},
	{2, 0, 1, -1, []Edge{{0, 0, 4, 2}, {0, 1, 3, 5}, {1, 1, 2, 0}, {0, 1, 0, -50}, {1, 1, 0, -1}}, nil, FlowResult{3, 15, []int64{0, 3, 0, 0, 0}, []Round{{[]int{0, 1}, 3, 5}}, []int64{0, 5}}},
	{2, 0, 1, -1, []Edge{{0, 1, 2, 7}, {0, 1, 3, 2}, {0, 1, 1, 7}}, nil, FlowResult{6, 27, []int64{2, 3, 1}, []Round{{[]int{0, 1}, 3, 2}, {[]int{0, 1}, 2, 7}, {[]int{0, 1}, 1, 7}}, []int64{0, 7}}},
	{2, 0, 1, -1, []Edge{{0, 1, 2, 7}, {1, 0, 5, -7}}, nil, FlowResult{2, 14, []int64{2, 0}, []Round{{[]int{0, 1}, 2, 7}}, []int64{-7, 0}}},
	{4, 0, 3, -1, []Edge{{0, 2, 1, 1}, {2, 3, 1, 1}, {0, 1, 1, 1}, {1, 3, 1, 1}}, nil, FlowResult{2, 4, []int64{1, 1, 1, 1}, []Round{{[]int{0, 1, 3}, 1, 2}, {[]int{0, 2, 3}, 1, 2}}, []int64{0, 1, 1, 2}}},
	{4, 0, 3, -1, []Edge{{0, 1, 2, 5}, {1, 3, 2, 4}, {0, 3, 2, 3}, {2, 3, 1, 0}, {2, 1, 2, 1}, {1, 2, 2, 3}}, nil, FlowResult{4, 23, []int64{2, 1, 2, 1, 0, 1}, []Round{{[]int{0, 3}, 2, 3}, {[]int{0, 1, 2, 3}, 1, 8}, {[]int{0, 1, 3}, 1, 9}}, []int64{0, 5, 8, 9}}},
	{3, 0, 2, -1, []Edge{{0, 2, 1, 2}, {1, 2, 1, 0}}, nil, FlowResult{1, 2, []int64{1, 0}, []Round{{[]int{0, 2}, 1, 2}}, []int64{0, 2, 2}}},
	{8, 6, 7, -1, []Edge{{0, 1, 1, 0}, {2, 0, 1, 0}, {1, 3, 1, 0}, {2, 1, 1, 1}, {0, 3, 1, 1}, {4, 2, 2, 0}, {3, 5, 2, 0}, {4, 3, 2, 3}, {2, 5, 2, 3}, {6, 4, 4, 0}, {5, 7, 4, 0}, {6, 5, 4, 7}, {4, 7, 4, 7}}, nil, FlowResult{8, 56, []int64{0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 4, 4, 4}, []Round{{[]int{6, 4, 2, 0, 1, 3, 5, 7}, 1, 0}, {[]int{6, 4, 2, 1, 0, 3, 5, 7}, 1, 2}, {[]int{6, 4, 3, 0, 1, 2, 5, 7}, 1, 4}, {[]int{6, 4, 3, 1, 0, 2, 5, 7}, 1, 6}, {[]int{6, 5, 2, 0, 1, 3, 4, 7}, 1, 8}, {[]int{6, 5, 2, 1, 0, 3, 4, 7}, 1, 10}, {[]int{6, 5, 3, 0, 1, 2, 4, 7}, 1, 12}, {[]int{6, 5, 3, 1, 0, 2, 4, 7}, 1, 14}}, []int64{7, 7, 7, 7, 7, 7, 0, 14}}},
	{2, 0, 1, -1, []Edge{{0, 1, 9223372036854775806, 1}}, nil, FlowResult{9223372036854775806, 9223372036854775806, []int64{9223372036854775806}, []Round{{[]int{0, 1}, 9223372036854775806, 1}}, []int64{0, 1}}},
	{2, 0, 1, 7, []Edge{{0, 1, 9223372036854775807, 1}}, nil, FlowResult{7, 7, []int64{7}, []Round{{[]int{0, 1}, 7, 1}}, []int64{0, 1}}},
	{3, 0, 2, -1, []Edge{{0, 1, 2, -4611686018427387904}, {1, 2, 1, 4611686018427387904}}, nil, FlowResult{1, 0, []int64{1, 1}, []Round{{[]int{0, 1, 2}, 1, 0}}, []int64{0, -4611686018427387904, 0}}},
	{7, 6, 3, -1, []Edge{{2, 3, 4, 9}, {0, 3, 4, 5}, {2, 1, 4, 0}, {1, 1, 0, 9}, {1, 3, 5, 1}, {5, 5, 0, 8}, {6, 1, 3, 9}, {4, 6, 2, 8}, {6, 3, 4, 4}, {2, 4, 0, 3}, {4, 3, 0, 8}, {5, 4, 5, 4}, {3, 6, 3, 4}, {4, 6, 3, 4}, {3, 4, 4, 9}, {6, 1, 0, 2}}, nil, FlowResult{7, 46, []int64{0, 0, 0, 0, 3, 0, 3, 0, 4, 0, 0, 0, 0, 0, 0, 0}, []Round{{[]int{6, 3}, 4, 4}, {[]int{6, 1, 3}, 3, 10}}, []int64{10, 9, 10, 10, 10, 10, 0}}},
	{5, 2, 1, -1, []Edge{{3, 1, 2, 7}, {4, 0, 4, 3}, {0, 1, 3, 2}, {0, 3, 5, 3}, {0, 2, 3, 0}, {3, 2, 0, 1}, {3, 3, 3, 8}, {0, 4, 4, 8}, {3, 2, 0, 5}, {3, 3, 5, 0}, {4, 2, 4, 1}, {0, 1, 1, 3}, {2, 1, 1, 9}, {0, 3, 5, 9}, {1, 0, 0, 9}}, nil, FlowResult{1, 9, []int64{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0}, []Round{{[]int{2, 1}, 1, 9}}, []int64{9, 9, 0, 9, 9}}},
	{6, 5, 2, -1, []Edge{{2, 3, 0, 1}, {5, 3, 1, 5}, {0, 5, 4, 8}, {0, 3, 0, 6}, {1, 3, 1, 0}, {1, 2, 3, 2}}, nil, FlowResult{0, 0, []int64{0, 0, 0, 0, 0, 0}, []Round{}, []int64{0, 0, 0, 0, 0, 0}}},
	{3, 0, 1, -1, []Edge{{2, 1, 2, 8}, {2, 2, 0, 6}, {1, 0, 4, 7}, {2, 0, 3, 12}, {2, 1, 2, 6}, {0, 2, 5, -5}, {0, 0, 1, 0}, {1, 2, 1, -4}}, nil, FlowResult{4, 8, []int64{2, 0, 0, 0, 2, 4, 0, 0}, []Round{{[]int{0, 2, 1}, 2, 1}, {[]int{0, 2, 1}, 2, 3}}, []int64{0, 3, -5}}},
	{5, 4, 0, -1, []Edge{{0, 0, 4, 1}, {2, 2, 5, 6}, {1, 0, 1, 1}, {0, 3, 5, 0}, {4, 3, 0, -4}, {4, 2, 5, -1}, {1, 4, 4, 6}, {3, 4, 3, 6}, {4, 3, 0, -4}, {3, 0, 5, 6}}, nil, FlowResult{0, 0, []int64{0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, []Round{}, []int64{0, 0, -1, 0, 0}}},
	{4, 3, 1, -1, []Edge{{0, 0, 1, 6}, {3, 1, 5, 0}, {1, 2, 2, -4}, {0, 2, 0, 2}, {0, 0, 5, 6}, {1, 3, 1, 8}, {2, 1, 5, 5}, {0, 3, 0, 10}}, nil, FlowResult{5, 0, []int64{0, 5, 0, 0, 0, 0, 0, 0}, []Round{{[]int{3, 1}, 5, 0}}, []int64{0, 0, -4, 0}}},
	{4, 1, 3, -1, []Edge{{1, 2, 1, 0}, {3, 3, 2, 0}, {2, 3, 0, 0}, {1, 1, 3, 1}, {2, 0, 2, 0}, {1, 3, 0, 1}, {3, 1, 3, 0}, {2, 0, 3, 1}, {0, 1, 3, 1}, {0, 2, 1, 1}, {3, 2, 0, 0}, {0, 3, 2, 1}}, nil, FlowResult{1, 1, []int64{1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1}, []Round{{[]int{1, 2, 0, 3}, 1, 1}}, []int64{0, 0, 0, 1}}},
	{6, 0, 1, -1, []Edge{{0, 3, 3, 0}, {3, 3, 0, 1}, {5, 2, 1, 0}, {2, 4, 3, 0}, {4, 3, 0, 1}, {4, 2, 1, 1}, {3, 4, 2, 1}, {4, 1, 0, 0}, {1, 1, 0, 1}}, nil, FlowResult{0, 0, []int64{0, 0, 0, 0, 0, 0, 0, 0, 0}, []Round{}, []int64{0, 0, 0, 0, 0, 0}}},
	{6, 2, 4, -1, []Edge{{5, 2, 1, 0}, {0, 2, 2, 1}, {5, 5, 0, 1}, {0, 1, 2, 0}, {0, 2, 3, 0}, {2, 1, 1, 1}, {5, 4, 2, 0}, {5, 1, 2, 1}, {4, 5, 3, 0}, {3, 3, 2, 0}, {4, 4, 0, 0}, {3, 0, 1, 0}}, nil, FlowResult{0, 0, []int64{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, []Round{}, []int64{0, 0, 0, 0, 0, 0}}},
	{3, 2, 1, 3, []Edge{{2, 1, 1, 3}, {2, 1, 4, 6}, {1, 1, 1, 5}, {2, 1, 4, 9}, {1, 0, 2, 4}, {1, 1, 1, 0}, {2, 1, 4, 2}, {0, 2, 4, 1}, {2, 1, 1, 8}}, nil, FlowResult{3, 6, []int64{0, 0, 0, 0, 0, 0, 3, 0, 0}, []Round{{[]int{2, 1}, 3, 2}}, []int64{2, 2, 0}}},
	{5, 3, 0, -1, []Edge{{4, 3, 3, 2}, {2, 1, 4, 8}, {2, 4, 3, 6}, {2, 1, 2, 2}, {2, 1, 4, 7}, {2, 4, 3, 4}, {4, 2, 3, 6}, {4, 2, 2, 3}, {1, 1, 1, 0}, {4, 2, 3, 8}, {1, 1, 4, 2}}, nil, FlowResult{0, 0, []int64{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, []Round{}, []int64{0, 0, 0, 0, 0}}},
	{6, 4, 2, -1, []Edge{{1, 1, 3, 0}, {1, 1, 3, 8}, {5, 3, 4, 4}, {0, 3, 4, 4}}, nil, FlowResult{0, 0, []int64{0, 0, 0, 0}, []Round{}, []int64{0, 0, 0, 0, 0, 0}}},
	{6, 0, 5, -1, []Edge{{3, 5, 1, 0}, {1, 3, 1, 7}, {1, 4, 1, 6}, {4, 5, 1, 0}, {0, 1, 1, 0}, {0, 2, 1, 0}, {2, 3, 1, 3}}, nil, FlowResult{2, 9, []int64{1, 0, 1, 1, 1, 1, 1}, []Round{{[]int{0, 2, 3, 5}, 1, 3}, {[]int{0, 1, 4, 5}, 1, 6}}, []int64{0, 0, 3, 6, 6, 6}}},
	{8, 0, 7, -1, []Edge{{0, 3, 1, 0}, {0, 1, 1, 0}, {1, 6, 1, 6}, {2, 4, 1, 1}, {3, 4, 1, 8}, {2, 6, 1, 4}, {1, 5, 1, 6}, {1, 4, 1, 9}, {2, 5, 1, 3}, {3, 5, 1, 3}, {6, 7, 1, 0}, {4, 7, 1, 0}, {3, 6, 1, 3}, {5, 7, 1, 0}, {0, 2, 1, 0}}, nil, FlowResult{3, 10, []int64{1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1}, []Round{{[]int{0, 2, 4, 7}, 1, 1}, {[]int{0, 3, 5, 7}, 1, 3}, {[]int{0, 1, 6, 7}, 1, 6}}, []int64{0, 0, 5, 3, 6, 6, 6, 6}}},
	{10, 0, 9, -1, []Edge{{3, 8, 1, 7}, {0, 3, 1, 0}, {0, 2, 1, 0}, {2, 7, 1, 6}, {1, 8, 1, 8}, {0, 1, 1, 0}, {6, 9, 1, 0}, {1, 6, 1, 6}, {8, 9, 1, 0}, {4, 5, 1, 4}, {3, 5, 1, 4}, {1, 7, 1, 5}, {4, 7, 1, 0}, {0, 4, 1, 0}, {5, 9, 1, 0}, {4, 8, 1, 5}, {7, 9, 1, 0}}, nil, FlowResult{4, 21, []int64{0, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1}, []Round{{[]int{0, 4, 7, 9}, 1, 0}, {[]int{0, 3, 5, 9}, 1, 4}, {[]int{0, 1, 6, 9}, 1, 6}, {[]int{0, 2, 7, 4, 8, 9}, 1, 11}}, []int64{0, 5, 0, 6, 6, 10, 11, 6, 11, 11}}},
	{3, 0, 2, -1, []Edge{{2, 2, 4, 4}, {2, 1, 4, 4}, {2, 0, 4, 7}, {1, 2, 5, 1}}, nil, FlowResult{0, 0, []int64{0, 0, 0, 0}, []Round{}, []int64{0, 0, 0}}},
	{7, 4, 3, -1, []Edge{{2, 0, 5, 7}, {1, 6, 1, 0}, {1, 4, 5, 3}, {3, 2, 1, 3}, {6, 6, 3, 6}, {2, 1, 2, 4}, {1, 2, 3, 4}, {3, 1, 5, 8}, {3, 6, 2, 4}, {5, 1, 3, 5}, {5, 0, 2, 2}, {5, 6, 4, 5}, {5, 1, 1, 6}, {5, 0, 3, 2}}, nil, FlowResult{0, 0, []int64{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, []Round{}, []int64{0, 0, 0, 0, 0, 0, 0}}},
	{6, 5, 0, -1, []Edge{{5, 1, 2, 9}, {0, 0, 5, 9}, {0, 0, 5, 6}, {1, 1, 5, 3}, {0, 1, 4, 4}, {3, 4, 1, 0}, {2, 4, 3, 5}, {1, 1, 3, 1}}, nil, FlowResult{0, 0, []int64{0, 0, 0, 0, 0, 0, 0, 0}, []Round{}, []int64{0, 0, 0, 0, 0, 0}}},
	{6, 4, 3, -1, []Edge{{5, 3, 1, -3}, {0, 3, 1, 5}, {1, 3, 0, 4}, {5, 0, 2, 1}, {2, 1, 3, 3}, {2, 3, 3, -3}, {0, 5, 0, 2}, {0, 2, 1, -3}, {3, 5, 3, 2}, {3, 5, 0, 1}, {0, 1, 0, 4}, {1, 2, 1, -2}, {1, 3, 1, -2}, {3, 3, 2, 5}, {5, 1, 1, 5}, {3, 4, 0, 2}, {0, 2, 0, 6}}, ErrNegativeCycle, FlowResult{0, 0, []int64{}, []Round{}, []int64{}}},
	{7, 2, 3, -1, []Edge{{0, 1, 1, -3}, {4, 3, 2, -1}, {5, 2, 1, -2}, {3, 6, 2, 0}, {1, 2, 3, 5}, {4, 1, 3, 1}, {3, 0, 2, 2}, {3, 2, 1, 5}, {4, 0, 2, -1}, {6, 5, 3, 0}, {1, 3, 2, 4}, {3, 6, 0, 3}, {5, 0, 0, 0}, {5, 2, 1, 1}, {4, 4, 2, 1}, {3, 5, 2, 5}, {6, 4, 3, -2}, {5, 3, 0, 0}, {1, 5, 1, -3}}, ErrNegativeCycle, FlowResult{0, 0, []int64{}, []Round{}, []int64{}}},
	{7, 4, 0, -1, []Edge{{1, 1, 3, 6}, {6, 3, 2, 4}, {4, 4, 1, 3}, {2, 0, 3, -1}, {6, 5, 2, 1}, {2, 5, 0, 5}, {3, 5, 0, 6}, {3, 1, 1, -2}, {5, 0, 2, -3}, {5, 0, 1, 2}, {5, 3, 2, 4}, {4, 4, 1, 6}, {1, 5, 2, -1}, {0, 0, 2, 6}, {2, 2, 2, 3}, {2, 2, 0, -1}, {3, 4, 3, 6}, {3, 4, 1, 3}, {5, 0, 3, 6}}, nil, FlowResult{0, 0, []int64{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}, []Round{}, []int64{-6, -2, 0, 0, 0, -3, 0}}},
}

// END PINNED

var (
	example    = []Edge{{0, 1, 3, 1}, {0, 2, 2, 4}, {1, 2, 2, 1}, {1, 3, 3, 5}, {2, 3, 3, 1}, {2, 3, 1, 9}}
	cycleEdges = []Edge{{0, 1, 2, 2}, {1, 2, 3, -4}, {2, 3, 3, 1}, {3, 1, 1, 2}, {3, 4, 2, 1}}
)

func sameResult(a, b *FlowResult) bool {
	return a.Flow == b.Flow && a.Cost == b.Cost && slices.Equal(a.EdgeFlows, b.EdgeFlows) && slices.Equal(a.Potentials, b.Potentials) &&
		slices.EqualFunc(a.Rounds, b.Rounds, func(x, y Round) bool { return reflect.DeepEqual(x, y) })
}

// solve is MinCostMaxFlow for a network that must be accepted.
func solve(t *testing.T, edges []Edge, n, source, sink int) *FlowResult {
	t.Helper()
	r, err := MinCostMaxFlow(edges, n, source, sink)
	if err != nil {
		t.Fatalf("%v: unexpected error: %v", edges, err)
	}
	return r
}

func wantResult(t *testing.T, edges []Edge, n, source, sink int, want FlowResult) {
	t.Helper()
	if got := solve(t, edges, n, source, sink); !sameResult(got, &want) {
		t.Fatalf("%v: got %+v, want %+v", edges, *got, want)
	}
}

// wantError checks that both functions fail with the error.
func wantError(t *testing.T, edges []Edge, n, source, sink int, want error) {
	t.Helper()
	if r, err := MinCostMaxFlow(edges, n, source, sink); r != nil || !errors.Is(err, want) {
		t.Fatalf("MinCostMaxFlow(%v): got %v and %v, want %v", edges, r, err, want)
	}
	if r, err := MinCostFlow(edges, n, source, sink, 2); r != nil || !errors.Is(err, want) {
		t.Fatalf("MinCostFlow(%v): got %v and %v, want %v", edges, r, err, want)
	}
}

/* ---------- references ---------- */

type refArc struct {
	u, v, edge int
	cost, sign int64
}

// residual lists the edges with room, and against them the edges that carry flow.
func residual(edges []Edge, used []int64) []refArc {
	var arcs []refArc
	for i, e := range edges {
		if used[i] < e.Capacity {
			arcs = append(arcs, refArc{e.U, e.V, i, e.Cost, 1})
		}
		if used[i] > 0 {
			arcs = append(arcs, refArc{e.V, e.U, i, -e.Cost, -1})
		}
	}
	return arcs
}

// findCycle returns the arcs of one negative cycle, or none.
func findCycle(arcs []refArc, n int) []refArc {
	dist := make([]int64, n)
	before := make([]int, n)
	last := -1
	for round := 0; round < n; round++ {
		last = -1
		for i, a := range arcs {
			if dist[a.u]+a.cost < dist[a.v] {
				dist[a.v] = dist[a.u] + a.cost
				before[a.v] = i
				last = a.v
			}
		}
		if last == -1 {
			return nil
		}
	}
	for step := 0; step < n; step++ {
		last = arcs[before[last]].u
	}
	cycle := []refArc{arcs[before[last]]}
	for v := cycle[0].u; v != last; v = arcs[before[v]].u {
		cycle = append(cycle, arcs[before[v]])
	}
	return cycle
}

// cancelCycles returns the value and the cost of the cheapest flow of amount units (-1: of the
// largest flow): it takes any flow, unit by unit, and cancels negative cycles until none is left.
// ok is false when amount is too large.
func cancelCycles(edges []Edge, n, source, sink int, amount int64) (flow, cost int64, ok bool) {
	used := make([]int64, len(edges))
	for source != sink && flow != amount {
		arcs := residual(edges, used)
		by := make([]int, n)
		reached := make([]bool, n)
		reached[source] = true
		for grown := true; grown; {
			grown = false
			for i, a := range arcs {
				if reached[a.u] && !reached[a.v] {
					reached[a.v], grown = true, true
					by[a.v] = i
				}
			}
		}
		if !reached[sink] {
			break
		}
		for v := sink; v != source; v = arcs[by[v]].u {
			used[arcs[by[v]].edge] += arcs[by[v]].sign
		}
		flow++
	}
	if amount != -1 && flow != amount {
		return 0, 0, false
	}
	for cycle := findCycle(residual(edges, used), n); cycle != nil; cycle = findCycle(residual(edges, used), n) {
		for _, a := range cycle {
			used[a.edge] += a.sign
		}
	}
	for i, e := range edges {
		cost += used[i] * e.Cost
	}
	return flow, cost, true
}

// checkResult checks everything that can be checked without another solver, in big integers.
func checkResult(t *testing.T, r *FlowResult, edges []Edge, n, source, sink int) {
	t.Helper()
	fail := func(what string) {
		t.Helper()
		t.Fatalf("%s: %v from %d to %d: %+v", what, edges, source, sink, *r)
	}
	if len(r.EdgeFlows) != len(edges) || len(r.Potentials) != n {
		fail("lengths")
	}
	net := make([]*big.Int, n)
	for v := range net {
		net[v] = new(big.Int)
	}
	cost := new(big.Int)
	for i, e := range edges {
		f := r.EdgeFlows[i]
		if f < 0 || f > e.Capacity {
			fail("capacity")
		}
		net[e.U].Add(net[e.U], big.NewInt(f))
		net[e.V].Sub(net[e.V], big.NewInt(f))
		cost.Add(cost, new(big.Int).Mul(big.NewInt(f), big.NewInt(e.Cost)))
		reduced := new(big.Int).Add(big.NewInt(e.Cost), big.NewInt(r.Potentials[e.U]))
		reduced.Sub(reduced, big.NewInt(r.Potentials[e.V]))
		if (f < e.Capacity && reduced.Sign() < 0) || (f > 0 && reduced.Sign() > 0) {
			fail("a residual entry with a negative reduced cost")
		}
	}
	if cost.Cmp(big.NewInt(r.Cost)) != 0 {
		fail("cost")
	}
	net[source].Sub(net[source], big.NewInt(r.Flow))
	net[sink].Add(net[sink], big.NewInt(r.Flow))
	for _, x := range net {
		if x.Sign() != 0 {
			fail("conservation")
		}
	}
	flow := int64(0)
	for k, round := range r.Rounds {
		if round.Path[0] != source || round.Path[len(round.Path)-1] != sink || round.Amount <= 0 {
			fail("a round")
		}
		if k > 0 && r.Rounds[k-1].UnitCost > round.UnitCost {
			fail("the cost per unit fell")
		}
		flow += round.Amount
		cost.Sub(cost, new(big.Int).Mul(big.NewInt(round.Amount), big.NewInt(round.UnitCost)))
	}
	if flow != r.Flow || cost.Sign() != 0 {
		fail("the sum of the rounds")
	}
}

// lcg is a small linear congruential generator, so the random networks are the same on every
// platform.
type lcg uint64

func (s *lcg) below(n int) int {
	*s = *s*6364136223846793005 + 1442695040888963407
	return int(uint64(*s>>33) % uint64(n))
}

type testCase struct {
	edges           []Edge
	n, source, sink int
}

// randomNetwork makes one of three kinds. 0: costs from 0; 1: costs p[v] - p[u] + extra for a hidden
// p, so many are negative and no cycle is; 2: an assignment of k workers to k jobs, where later
// rounds often take flow back.
func randomNetwork(rng *lcg, kind int) testCase {
	if kind == 2 {
		k := 2 + rng.below(3)
		c := testCase{nil, 2*k + 2, 0, 2*k + 1}
		for i := 1; i <= k; i++ {
			c.edges = append(c.edges, Edge{0, i, 1, 0}, Edge{k + i, c.sink, 1, 0})
			for j := 1; j <= k; j++ {
				if rng.below(5) > 0 {
					c.edges = append(c.edges, Edge{i, k + j, 1, int64(rng.below(10))})
				}
			}
		}
		return c
	}
	n := 2 + rng.below(6)
	c := testCase{nil, n, rng.below(n), 0}
	c.sink = (c.source + 1 + rng.below(n-1)) % n
	p := make([]int, n)
	for v := range p {
		p[v] = rng.below(19) - 9
	}
	for m := 1 + rng.below(3*n); m > 0; m-- {
		u, v, capacity := rng.below(n), rng.below(n), int64(rng.below(6))
		cost := rng.below(10)
		if kind == 1 {
			cost = p[v] - p[u] + rng.below(2)*rng.below(8)
		}
		c.edges = append(c.edges, Edge{u, v, capacity, int64(cost)})
	}
	return c
}

// doubling returns a network with 2k+2 vertices and 4k+1 edges that takes 2^k rounds (after Zadeh,
// 1973).
func doubling(k int) testCase {
	c := testCase{[]Edge{{0, 1, 1, 0}}, 2, 0, 1}
	flow, dearest := int64(1), int64(0)
	for ; k > 0; k-- {
		price := dearest + 1
		c.edges = append(c.edges, Edge{c.n, c.source, flow, 0}, Edge{c.sink, c.n + 1, flow, 0}, Edge{c.n, c.sink, flow, price}, Edge{c.source, c.n + 1, flow, price})
		c.source, c.sink, c.n = c.n, c.n+1, c.n+2
		flow, dearest = 2*flow, 2*price
	}
	return c
}

/* ---------- the example and small networks ---------- */

func TestExample(t *testing.T) {
	wantResult(t, example, 4, 0, 3, FlowResult{5, 25, []int64{3, 2, 1, 2, 3, 0},
		[]Round{{[]int{0, 1, 2, 3}, 2, 3}, {[]int{0, 2, 3}, 1, 5}, {[]int{0, 1, 3}, 1, 6}, {[]int{0, 2, 1, 3}, 1, 8}},
		[]int64{0, 3, 4, 8}})
	checkResult(t, solve(t, example, 4, 0, 3), example, 4, 0, 3)
	for k, want := range []int64{0, 3, 6, 11, 17, 25} {
		if r, err := MinCostFlow(example, 4, 0, 3, int64(k)); err != nil || r.Cost != want || r.Flow != int64(k) {
			t.Fatalf("%d units: got %+v and %v, want the cost %d", k, r, err, want)
		}
	}
	if r, err := MinCostFlow(example, 4, 0, 3, 6); r != nil || !errors.Is(err, ErrAmountTooLarge) {
		t.Fatalf("6 units: got %v and %v", r, err)
	}
}

func TestSmallNetworks(t *testing.T) {
	// Nothing to send: no edges, a sink out of reach, a source that is the sink.
	wantResult(t, nil, 2, 0, 1, FlowResult{Potentials: []int64{0, 0}})
	wantResult(t, []Edge{{0, 1, 5, 1}, {3, 2, 5, 1}}, 4, 0, 3, FlowResult{EdgeFlows: []int64{0, 0}, Potentials: []int64{0, 0, 0, 0}})
	wantResult(t, []Edge{{0, 1, 2, 3}, {1, 0, 2, -3}}, 2, 0, 0, FlowResult{EdgeFlows: []int64{0, 0}, Potentials: []int64{-3, 0}})
	wantResult(t, nil, 1, 0, 0, FlowResult{Potentials: []int64{0}})
	for _, sink := range []int{0, 1} {
		if _, err := MinCostFlow(nil, 2, 0, sink, 0); err != nil {
			t.Fatalf("0 units are always possible: %v", err)
		}
		if _, err := MinCostFlow(nil, 2, 0, sink, 1); !errors.Is(err, ErrAmountTooLarge) {
			t.Fatalf("1 unit to %d: %v", sink, err)
		}
	}
	// A loop never carries flow, and an edge of capacity 0 does not exist, whatever its cost.
	wantResult(t, []Edge{{0, 0, 4, 2}, {0, 1, 3, 5}, {1, 1, 2, 0}, {0, 1, 0, -50}, {1, 1, 0, -1}}, 2, 0, 1,
		FlowResult{3, 15, []int64{0, 3, 0, 0, 0}, []Round{{[]int{0, 1}, 3, 5}}, []int64{0, 5}})
	// Parallel edges fill from the cheapest, and on a tie from the first one given.
	parallel := []Edge{{0, 1, 2, 7}, {0, 1, 3, 2}, {0, 1, 1, 7}}
	if r := solve(t, parallel, 2, 0, 1); !slices.Equal(r.EdgeFlows, []int64{2, 3, 1}) {
		t.Fatalf("parallel edges: %v", r.EdgeFlows)
	}
	if r, err := MinCostFlow(parallel, 2, 0, 1, 4); err != nil || !slices.Equal(r.EdgeFlows, []int64{1, 3, 0}) {
		t.Fatalf("4 units over parallel edges: %v and %v", r, err)
	}
	// Opposite edges.
	if r := solve(t, []Edge{{0, 1, 2, 7}, {1, 0, 5, -7}}, 2, 0, 1); !slices.Equal(r.EdgeFlows, []int64{2, 0}) {
		t.Fatalf("opposite edges: %v", r.EdgeFlows)
	}
}

func TestInvalidInput(t *testing.T) {
	for _, bad := range []Edge{{0, 2, 1, 1}, {2, 0, 1, 1}, {-1, 0, 1, 1}, {0, -1, 1, 1}, {0, 2, 0, 1}, {0, 1, -1, 1}} {
		wantError(t, []Edge{{0, 1, 1, 1}, bad}, 2, 0, 1, ErrInvalidNetwork)
	}
	for _, ends := range [][2]int{{2, 0}, {0, 2}, {-1, 0}, {0, -1}} {
		wantError(t, []Edge{{0, 1, 1, 1}}, 2, ends[0], ends[1], ErrInvalidNetwork)
	}
	wantError(t, nil, 0, 0, 0, ErrInvalidNetwork)
	wantError(t, nil, -1, 0, 0, ErrInvalidNetwork)
	if _, err := MinCostFlow(example, 4, 0, 3, -1); !errors.Is(err, ErrInvalidNetwork) {
		t.Fatalf("a negative amount: %v", err)
	}
}

func TestNegativeCycle(t *testing.T) {
	wantError(t, cycleEdges, 5, 0, 4, ErrNegativeCycle)
	wantError(t, []Edge{{0, 1, 1, 1}, {1, 1, 1, -1}}, 2, 0, 1, ErrNegativeCycle)               // a self-loop
	wantError(t, []Edge{{0, 1, 1, 2}, {1, 0, 1, -3}}, 2, 0, 0, ErrNegativeCycle)               // also when there is nothing to send
	wantError(t, []Edge{{0, 1, 2, 3}, {2, 3, 1, 1}, {3, 2, 1, -2}}, 4, 0, 1, ErrNegativeCycle) // also out of the source's reach
	open := slices.Clone(cycleEdges)
	open[3].Capacity = 0 // an edge without capacity closes no cycle
	if r := solve(t, open, 5, 0, 4); r.Flow != 2 || r.Cost != 0 {
		t.Fatalf("without the cycle: %+v", *r)
	}
	zero := slices.Clone(cycleEdges)
	zero[3].Cost = 3 // a cycle of cost 0 is allowed
	checkResult(t, solve(t, zero, 5, 0, 4), zero, 5, 0, 4)
}

/* ---------- random networks ---------- */

func TestRandomNetworks(t *testing.T) {
	rng := lcg(20270101)
	carried, tooLarge := 0, 0
	for i := 0; i < 3000; i++ {
		c := randomNetwork(&rng, i%3)
		r := solve(t, c.edges, c.n, c.source, c.sink)
		checkResult(t, r, c.edges, c.n, c.source, c.sink)
		if flow, cost, _ := cancelCycles(c.edges, c.n, c.source, c.sink, -1); flow != r.Flow || cost != r.Cost {
			t.Fatalf("%+v: got %d at %d, want %d at %d", c, r.Flow, r.Cost, flow, cost)
		}
		amount := int64(rng.below(int(r.Flow) + 2))
		part, err := MinCostFlow(c.edges, c.n, c.source, c.sink, amount)
		_, cost, ok := cancelCycles(c.edges, c.n, c.source, c.sink, amount)
		if ok != (err == nil) || ok != (amount <= r.Flow) || (!ok && !errors.Is(err, ErrAmountTooLarge)) {
			t.Fatalf("%+v: %d units: %v", c, amount, err)
		}
		if ok {
			checkResult(t, part, c.edges, c.n, c.source, c.sink)
			if part.Cost != cost {
				t.Fatalf("%+v: %d units cost %d, want %d", c, amount, part.Cost, cost)
			}
		} else {
			tooLarge++
		}
		if r.Flow > 0 {
			carried++
		}
	}
	if carried < 1500 || tooLarge < 500 {
		t.Fatalf("the networks are too much alike: %d carry flow, %d amounts are too large", carried, tooLarge)
	}
}

func TestLargerNetwork(t *testing.T) {
	rng := lcg(7)
	const n = 60
	var edges []Edge
	for k := 0; k < 500; k++ {
		u, v, capacity := rng.below(n), rng.below(n), int64(rng.below(10))
		edges = append(edges, Edge{u, v, capacity, int64(v*37%101 - u*37%101 + rng.below(50))})
	}
	r := solve(t, edges, n, 0, n-1)
	checkResult(t, r, edges, n, 0, n-1)
	if flow, cost, _ := cancelCycles(edges, n, 0, n-1, -1); flow != r.Flow || cost != r.Cost || flow < 10 {
		t.Fatalf("got %d at %d, want %d at %d", r.Flow, r.Cost, flow, cost)
	}
}

/* ---------- work ---------- */

func TestWork(t *testing.T) {
	counted := func(edges []Edge, n, source, sink int) counters {
		t.Helper()
		var c counters
		if _, err := run(edges, n, source, sink, unreached, &c); err != nil {
			t.Fatal(err)
		}
		return c
	}
	// Bellman-Ford runs only when a cost is negative, and stops after a round without a change.
	if c := counted(example, 4, 0, 3); c.relaxRounds != 0 || c.searches != 5 {
		t.Fatalf("the example: %+v", c)
	}
	var forward []Edge
	for u := 0; u < 49; u++ {
		forward = append(forward, Edge{u, u + 1, 1, -1})
	}
	if c := counted(forward, 50, 0, 49); c.relaxRounds != 2 {
		t.Fatalf("a chain in order: %+v", c)
	}
	slices.Reverse(forward)
	if c := counted(forward, 50, 0, 49); c.relaxRounds != 50 {
		t.Fatalf("a chain in reverse: %+v", c)
	}

	// Every vertex improves all the later ones, so the heap fills with stale entries; no search may
	// read the entries of a vertex twice.
	const k = 40
	var dense []Edge
	for i := 0; i < k; i++ {
		for j := i + 1; j < k; j++ {
			dense = append(dense, Edge{i, j, 1, int64(2*(j-i) - 1)})
		}
	}
	if c := counted(dense, k, 0, k-1); c.entryReads > c.searches*2*len(dense) || c.pushes <= 700 {
		t.Fatalf("stale entries: %+v", c)
	}

	// The sink is the nearest vertex, and the first search stops there: it reads the 201 entries of
	// the source. Only the last one, which misses the sink, reads all it can reach.
	star := []Edge{{0, 1, 1, 1}}
	for v := 2; v < 202; v++ {
		star = append(star, Edge{0, v, 1, 5})
	}
	for v := 2; v < 201; v++ {
		star = append(star, Edge{v, v + 1, 1, 5})
	}
	if c := counted(star, 202, 0, 1); c.entryReads != 201+799 {
		t.Fatalf("the stop at the sink: %+v", c)
	}

	// Four more edges can double the rounds.
	for step := 0; step < 9; step++ {
		d := doubling(step)
		if r := solve(t, d.edges, d.n, d.source, d.sink); r.Flow != 1<<step || len(r.Rounds) != 1<<step {
			t.Fatalf("step %d: a flow of %d in %d rounds", step, r.Flow, len(r.Rounds))
		}
	}
}

/* ---------- 64 bits ---------- */

func TestOverflowIsReported(t *testing.T) {
	// In the first potentials: -2^62 - 2^62 = -2^63 still fits, one less does not.
	h, err := firstPotentials([]Edge{{0, 1, 1, -half}, {1, 2, 1, -half}}, 3, nil)
	if err != nil || !slices.Equal(h, []int64{0, -half, math.MinInt64}) {
		t.Fatalf("potentials at the limit: %v and %v", h, err)
	}
	wantError(t, []Edge{{0, 1, 1, -half}, {1, 2, 1, -half - 1}}, 3, 0, 2, ErrOverflow)
	// In the cost of a backward entry: -(-2^63) = 2^63.
	wantError(t, []Edge{{0, 1, 1, math.MinInt64}}, 2, 0, 1, ErrOverflow)
	// In a reduced cost: 2^62 + 0 - (-2^62) = 2^63.
	wantError(t, []Edge{{0, 1, 1, half}, {2, 1, 1, -half}}, 3, 0, 1, ErrOverflow)
	// In a distance: 2^62 + 2^62 = 2^63.
	wantError(t, []Edge{{0, 1, 1, half}, {1, 2, 1, half}}, 3, 0, 2, ErrOverflow)
	// In the cost: 2 * 2^62 as one product, and 2^62 + 2^62 as the sum of two rounds.
	wantError(t, []Edge{{0, 1, 2, half}}, 2, 0, 1, ErrOverflow)
	wantError(t, []Edge{{0, 1, 1, half}, {0, 1, 1, half}}, 2, 0, 1, ErrOverflow)
	// 2^63-1 is the mark for "not reached", so it is no result; 2^63-2 is the largest.
	wantError(t, []Edge{{0, 1, 1, math.MaxInt64}}, 2, 0, 1, ErrOverflow)
	if r := solve(t, []Edge{{0, 1, 1, math.MaxInt64 - 1}}, 2, 0, 1); r.Cost != math.MaxInt64-1 {
		t.Fatalf("the largest cost: %d", r.Cost)
	}
	// In the flow: 2^62 + 2^62 = 2^63, at cost 0. A capacity may be 2^63-1, as long as the flow stays
	// below it.
	for _, edges := range [][]Edge{{{0, 1, half, 0}, {0, 1, half, 0}}, {{0, 1, math.MaxInt64, 0}}} {
		if r, err := MinCostMaxFlow(edges, 2, 0, 1); r != nil || !errors.Is(err, ErrOverflow) {
			t.Fatalf("%v: got %v and %v", edges, r, err)
		}
	}
	if r := solve(t, []Edge{{0, 1, half, 0}, {0, 1, half - 2, 0}}, 2, 0, 1); r.Flow != math.MaxInt64-1 {
		t.Fatalf("the largest flow: %d", r.Flow)
	}
	if r := solve(t, []Edge{{0, 1, math.MaxInt64, 1}, {1, 2, 5, 1}}, 3, 0, 2); r.Cost != 10 {
		t.Fatalf("an unlimited edge: %d", r.Cost)
	}
}

func TestHugeNumbers(t *testing.T) {
	// Small networks with every capacity times a and every cost times b: the result is the small one
	// times a and a*b. Up to the bound (F+3) * V * C < 2^63-1 nothing is reported; above it the
	// result is exact or ErrOverflow, never a wrong number.
	rng := lcg(62)
	exact, reported := 0, 0
	for i := 0; i < 3000; i++ {
		c := randomNetwork(&rng, i%3)
		small := solve(t, c.edges, c.n, c.source, c.sink)
		a, b := int64(1)<<rng.below(45), int64(1)<<rng.below(45)
		edges := slices.Clone(c.edges)
		dearest := int64(1)
		for k := range edges {
			edges[k].Capacity *= a
			edges[k].Cost *= b
			dearest = max(dearest, edges[k].Cost, -edges[k].Cost)
		}
		flow := new(big.Int).Mul(big.NewInt(small.Flow), big.NewInt(a))
		cost := new(big.Int).Mul(new(big.Int).Mul(big.NewInt(small.Cost), big.NewInt(a)), big.NewInt(b))
		bound := new(big.Int).Add(flow, big.NewInt(3))
		bound.Mul(bound, new(big.Int).Mul(big.NewInt(int64(c.n)), big.NewInt(dearest)))
		r, err := MinCostMaxFlow(edges, c.n, c.source, c.sink)
		if err != nil {
			if !errors.Is(err, ErrOverflow) || bound.Cmp(big.NewInt(math.MaxInt64)) < 0 {
				t.Fatalf("%v: %v", edges, err)
			}
			reported++
			continue
		}
		if flow.Cmp(big.NewInt(r.Flow)) != 0 || cost.Cmp(big.NewInt(r.Cost)) != 0 {
			t.Fatalf("%v: got %d at %d, want %v at %v", edges, r.Flow, r.Cost, flow, cost)
		}
		checkResult(t, r, edges, c.n, c.source, c.sink)
		exact++
	}
	if exact < 2000 || reported < 200 {
		t.Fatalf("%d exact, %d reported", exact, reported)
	}
}

/* ---------- agreement with Python ---------- */

func TestAgreementWithPython(t *testing.T) {
	for i, c := range pythonCases {
		var r *FlowResult
		var err error
		if c.amount == -1 {
			r, err = MinCostMaxFlow(c.edges, c.n, c.source, c.sink)
		} else {
			r, err = MinCostFlow(c.edges, c.n, c.source, c.sink, c.amount)
		}
		if !errors.Is(err, c.err) || (err == nil && !sameResult(r, &c.result)) {
			t.Errorf("case %d: got %+v and %v, want %+v and %v", i, r, err, c.result, c.err)
		}
	}
}
