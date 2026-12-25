//! The filter of Engine > Stream. It runs in the browser as `filter.wasm`, which is this file built with
//!
//!   rustc --edition 2021 --crate-type cdylib --target wasm32-unknown-unknown -C opt-level=3 -C lto=fat \
//!     -C codegen-units=1 -C panic=abort -C strip=symbols -C target-feature=+simd128 filter.rs -o filter.wasm
//!
//! and is tested with `rustc --edition 2021 --test filter.rs -o filter-test && ./filter-test`.
//! No crates. The caller is filter.ts, in one thread; it writes to `room()` and reads from the pointers.

#[derive(Default)]
struct Stream {
    /// Lower-case text of every line, one after the other, and where each one ends.
    text: Vec<u8>,
    ends: Vec<usize>,
    time: Vec<u32>,
    run: Vec<u16>,
    tool: Vec<u8>,
    kind: Vec<u8>,
    /// Which questions each line answers: see the bits below.
    pass: Vec<u8>,
    hits: Vec<u32>,
    cells: Vec<u32>,
    input: Vec<u8>,
}

const TOOL: u8 = 1;
const RUN: u8 = 2;
/// Kind and text. The grid never leaves these out.
const REST: u8 = 4;
const ALL: u8 = TOOL | RUN | REST;

const FAILED: u8 = 4;
const WAITS: u8 = 5;

/// Bytes in front of the text for each line: time u32, run u16, tool u8, kind u8, little-endian.
const HEAD: usize = 8;

fn holds(text: &[u8], wanted: &[u8]) -> bool {
    let Some((&first, rest)) = wanted.split_first() else {
        return true;
    };
    if text.len() < wanted.len() {
        return false;
    }
    let last = text.len() - rest.len();
    let mut at = 0;
    while let Some(step) = text[at..last].iter().position(|&byte| byte == first) {
        at += step + 1;
        if &text[at..at + rest.len()] == rest {
            return true;
        }
    }
    false
}

impl Stream {
    fn push(&mut self, count: usize, bytes: usize) {
        let (heads, text) = self.input[..count * HEAD + bytes].split_at(count * HEAD);
        for head in heads.chunks_exact(HEAD) {
            self.time.push(u32::from_le_bytes([head[0], head[1], head[2], head[3]]));
            self.run.push(u16::from_le_bytes([head[4], head[5]]));
            self.tool.push(head[6]);
            self.kind.push(head[7]);
        }
        for line in text.split(|&byte| byte == b'\n').take(count) {
            self.text.extend_from_slice(line);
            self.ends.push(self.text.len());
        }
    }

    /// `input` holds one byte for each run (0 is out), then the wanted text. A run past the end is out.
    fn find(&mut self, from: usize, tools: u32, kinds: u32, any_run: bool, runs: usize, wanted: usize) -> usize {
        self.pass.truncate(from);
        let keep = self.hits.partition_point(|&hit| (hit as usize) < from);
        self.hits.truncate(keep);
        let (runs, rest) = self.input.split_at(runs);
        let wanted = &rest[..wanted];
        for line in self.pass.len()..self.kind.len() {
            let mut pass = 0;
            if tools >> (self.tool[line] & 31) & 1 == 1 {
                pass |= TOOL;
            }
            if any_run || runs.get(self.run[line] as usize).is_some_and(|&on| on != 0) {
                pass |= RUN;
            }
            let start = if line == 0 { 0 } else { self.ends[line - 1] };
            if kinds >> (self.kind[line] & 31) & 1 == 1 && holds(&self.text[start..self.ends[line]], wanted) {
                pass |= REST;
            }
            self.pass.push(pass);
            if pass == ALL {
                self.hits.push(line as u32);
            }
        }
        self.hits.len()
    }

    /// Three grids of lanes by columns, one after the other: lines, failures, waits.
    /// A lane does not leave itself out: with lanes by tool, the choice of tools is not used.
    /// `start` can be before the first line.
    fn grid(&mut self, by_run: bool, lanes: usize, start: i64, step: i64, columns: usize, until: usize) {
        let size = lanes * columns;
        self.cells.clear();
        self.cells.resize(size * 3, 0);
        let needed = REST | if by_run { TOOL } else { RUN };
        for line in 0..until.min(self.pass.len()) {
            let after = i64::from(self.time[line]) - start;
            if after < 0 || after >= step * columns as i64 {
                continue;
            }
            let column = (after / step) as usize;
            let lane = if by_run { self.run[line] as usize } else { self.tool[line] as usize };
            if lane >= lanes || self.pass[line] & needed != needed {
                continue;
            }
            let cell = lane * columns + column;
            self.cells[cell] += 1;
            match self.kind[line] {
                FAILED => self.cells[size + cell] += 1,
                WAITS => self.cells[size * 2 + cell] += 1,
                _ => {}
            }
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod exports {
    use super::Stream;
    use std::cell::RefCell;

    thread_local!(static STREAM: RefCell<Stream> = RefCell::default());

    fn with<T>(work: impl FnOnce(&mut Stream) -> T) -> T {
        STREAM.with_borrow_mut(work)
    }

    #[no_mangle]
    extern "C" fn room(bytes: usize) -> *mut u8 {
        with(|stream| {
            if stream.input.len() < bytes {
                stream.input.resize(bytes, 0);
            }
            stream.input.as_mut_ptr()
        })
    }

    #[no_mangle]
    extern "C" fn push(count: usize, bytes: usize) {
        with(|stream| stream.push(count, bytes));
    }

    #[no_mangle]
    extern "C" fn find(from: usize, tools: u32, kinds: u32, any_run: u32, runs: usize, wanted: usize) -> usize {
        with(|stream| stream.find(from, tools, kinds, any_run != 0, runs, wanted))
    }

    #[no_mangle]
    extern "C" fn hits() -> *const u32 {
        with(|stream| stream.hits.as_ptr())
    }

    #[no_mangle]
    extern "C" fn grid(by_run: u32, lanes: usize, start: f64, step: u32, columns: usize, until: usize) -> *const u32 {
        with(|stream| {
            stream.grid(by_run != 0, lanes, start as i64, i64::from(step.max(1)), columns, until);
            stream.cells.as_ptr()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stream(lines: &[(u32, u16, u8, u8, &str)]) -> Stream {
        let mut stream = Stream::default();
        let text = lines.iter().map(|line| line.4).collect::<Vec<_>>().join("\n");
        for (time, run, tool, kind, _) in lines {
            stream.input.extend_from_slice(&time.to_le_bytes());
            stream.input.extend_from_slice(&run.to_le_bytes());
            stream.input.extend_from_slice(&[*tool, *kind]);
        }
        stream.input.extend_from_slice(text.as_bytes());
        stream.push(lines.len(), text.len());
        stream
    }

    fn find(stream: &mut Stream, from: usize, tools: u32, kinds: u32, wanted: &str) -> Vec<u32> {
        stream.input = wanted.as_bytes().to_vec();
        stream.find(from, tools, kinds, true, 0, wanted.len());
        stream.hits.clone()
    }

    #[test]
    fn finds_text_at_the_edges() {
        assert!(holds(b"abc", b""));
        assert!(holds(b"abc", b"abc"));
        assert!(holds(b"aab", b"ab"));
        assert!(holds(b"xxc", b"c"));
        assert!(!holds(b"ab", b"abc"));
        assert!(!holds(b"", b"a"));
    }

    #[test]
    fn filters_by_every_question_and_goes_on_where_it_stopped() {
        let mut all = stream(&[(0, 0, 0, 0, "read a"), (5, 1, 1, 4, "ran b"), (9, 0, 1, 2, "read b"), (9, 1, 0, 5, "")]);
        assert_eq!(find(&mut all, 0, !0, !0, ""), [0, 1, 2, 3]);
        assert_eq!(find(&mut all, 0, 2, !0, ""), [1, 2]);
        assert_eq!(find(&mut all, 0, !0, 1 << 4, ""), [1]);
        assert_eq!(find(&mut all, 0, !0, !0, "read"), [0, 2]);
        assert_eq!(find(&mut all, 2, !0, !0, "read"), [0, 2]);
        all.input = vec![0, 1];
        all.find(0, !0, !0, false, 2, 0);
        assert_eq!(all.hits, [1, 3]);
    }

    #[test]
    fn a_lane_does_not_leave_itself_out() {
        let mut all = stream(&[(0, 0, 0, 0, "x"), (5, 0, 1, 4, "x"), (15, 1, 1, 5, "x"), (40, 0, 0, 0, "x")]);
        find(&mut all, 0, 1, !0, "");
        all.grid(false, 2, 0, 10, 2, 4);
        assert_eq!(all.cells, [1, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 1]);
        all.grid(true, 2, 0, 10, 2, 4);
        assert_eq!(all.cells[..4], [1, 0, 0, 0]);
        all.grid(false, 2, 0, 10, 2, 1);
        assert_eq!(all.cells[..4], [1, 0, 0, 0]);
        all.grid(false, 2, -5, 10, 2, 4);
        assert_eq!(all.cells[..4], [1, 0, 0, 1]);
    }
}
