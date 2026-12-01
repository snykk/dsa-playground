# Hashing

Hashing turns a key into an array index, so lookups, inserts and deletes take O(1) on average. The six topics are the key-value map, the rules for two keys that land in one slot, the set that keeps only keys, and three summaries that trade exactness for memory: the Bloom filter (membership), the Count-Min Sketch (counts) and HyperLogLog (distinct counts).

## Topics

Read them in this order.

| # | Topic | What it adds | Level |
|---|-------|--------------|-------|
| 1 | [Hash Table](Hash_Table/) | The key-value map. Separate chaining and a doubling resize, plus `get_or_default`, `put_if_absent`, `update` and `copy`. | Beginner |
| 2 | [Collision Handling](Collision_Handling/) | What happens when two keys share a slot. Chaining, linear probing and quadratic probing, with tombstones for deletes. | Intermediate |
| 3 | [Hash Set](Hash_Set/) | A hash table that keeps only keys. Each element is stored once and membership is O(1) on average. | Beginner |
| 4 | [Bloom Filter](Bloom_Filter/) | A bit array and k hashes. Tiny and fast, but it can say maybe for an item never added, and it cannot delete. | Intermediate |
| 5 | [Count-Min Sketch](Count_Min_Sketch/) | Counters instead of bits: depth rows of width counters estimate how often each item came, never too low. Conservative update and merging. | Intermediate |
| 6 | [HyperLogLog](HyperLogLog/) | How many distinct items: 2^p registers keep the longest run of leading zeros in the hashes routed to them, and a harmonic mean turns them into a count within about 1.04 / sqrt(m). Linear counting at small counts, and merging. | Advanced |

A hash function maps a key to a number, and the number modulo the array size gives a slot. Different keys can map to the same slot (a collision), so every structure here needs a rule for it. Hash_Table and Hash_Set double their buckets when the load exceeds 0.75.

## How They Compare

| Structure | Stores | Answers | Collisions | Core cost |
|-----------|--------|---------|------------|-----------|
| Hash table | key-value pairs | the value for a key | chaining; resizes when the load exceeds 0.75 | O(1) average |
| Collision handling | key-value pairs, with a fixed capacity | the value for a key | chaining, linear probing or quadratic probing; no resizing | O(1 + load) chaining |
| Hash set | distinct keys | is the key present | chaining; resizes when the load exceeds 0.75 | O(1) average |
| Bloom filter | bits only, no items | maybe present, or definitely absent | ignored: different items may set the same bits | O(k) |
| Count-Min Sketch | counters only, no items | an estimate of the count, never too low | ignored: colliding items add to the same counter, and the minimum over the rows limits the damage | O(depth) |
| HyperLogLog | small registers only, no items | an estimate of the number of distinct items | ignored: items that share a register keep only the largest rank | O(1) add, O(m) estimate |

The worst case is O(n) for the table, the set and both collision rules, when every key lands in one bucket. Space is O(n), except for open addressing (O(capacity)), the Bloom filter (about 9.6 bits per item at 1% false positives; for 1000 items the code uses 9586 bits and 7 hashes) the Count-Min Sketch (width * depth counters, whatever the number of items; 272 x 5 for an error of at most 1% of the total with probability 99%) and HyperLogLog (m one-byte registers, whatever the number of items; 16,384 of them for a standard error of 0.81%).

## Choosing One

| Situation | Use | Why |
|-----------|-----|-----|
| Look up a value by key | Hash table | O(1) average, and it resizes by itself |
| Remove duplicates, or ask "have I seen this?" | Hash set | no values to store, and membership is O(1) on average |
| See how collisions change behavior | Collision handling | chaining and probing side by side, with deletes and a full table |
| Membership over a huge set, where memory matters and an occasional false yes is fine | Bloom filter | a few bits per item and no false negatives |
| How often each item occurs in a stream with too many distinct items to count each one | Count-Min Sketch | fixed memory; the estimate is never low and at most epsilon * N high with probability 1 - delta |
| How many distinct items a stream holds, when a set of them would not fit | HyperLogLog | fixed memory, duplicates change nothing, and sketches merge; standard error about 1.04 / sqrt(m) |
| Keys must come back in sorted order | a tree or a sorted list | a hash table does not keep keys in order |

## Common Pitfalls

- O(1) is an average: if every key hits one bucket, each operation is O(n).
- In open addressing, emptying a slot on delete loses keys; a tombstone is needed so later probes do not stop too early.
- The open-addressing tables in `Collision_Handling` have a fixed capacity and raise an exception when full.
- Neither the table nor the set sorts keys or keeps insertion order.
- A Bloom filter yes means maybe present. Only a no is exact, and an item cannot be deleted.
- A Count-Min Sketch estimate is an upper bound, and its error is relative to the whole stream, not to the item: rare items get large relative errors.
- A HyperLogLog needs a well-mixed 64-bit hash and linear counting at small counts; its raw estimate of an almost empty sketch is about 0.72 * m.

## Related

- [Array](../Linear/Array/): read first.
- [Singly Linked List](../Linear/Linked_List/Singly/): read first; chaining stores colliding keys in lists.
- [LRU Cache](../Advanced_Structures/LRU_Cache/): a hash map plus a doubly linked list.
- [LFU Cache](../Advanced_Structures/LFU_Cache/): a hash map plus one ordered list per use count.
- [String Data Structures](../Linear/String/): string keys are hashed with a polynomial rolling hash.
