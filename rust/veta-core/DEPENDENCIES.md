# What came with the parts

These packages are new in `Cargo.lock` since the gateway serves the crates next door. They are the dependencies of
those crates; the gateway itself adds only `time`. None is copied into this repository: `Cargo.lock` pins each archive
and its checksum. Many are for other systems only and are not built here. MIT is chosen where it is offered. Keep the
notices when you distribute a binary.

SQLite itself, inside `libsqlite3-sys`, is in the [public domain](https://www.sqlite.org/copyright.html).

| Package | Licence | Text |
| --- | --- | --- |
| [cc 1.15.0](https://docs.rs/crate/cc/1.15.0/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/cc/1.15.0/source/LICENSE-MIT) |
| [chacha20 0.10.2](https://docs.rs/crate/chacha20/0.10.2/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/chacha20/0.10.2/source/LICENSE-MIT) |
| [constant_time_eq 0.6.2](https://docs.rs/crate/constant_time_eq/0.6.2/source/) | CC0-1.0 OR MIT-0 OR Apache-2.0 | [LICENSE-MIT0](https://docs.rs/crate/constant_time_eq/0.6.2/source/LICENSE-MIT0) |
| [core-foundation 0.10.1](https://docs.rs/crate/core-foundation/0.10.1/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/core-foundation/0.10.1/source/LICENSE-MIT) |
| [core-foundation-sys 0.8.7](https://docs.rs/crate/core-foundation-sys/0.8.7/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/core-foundation-sys/0.8.7/source/LICENSE-MIT) |
| [cpufeatures 0.3.2](https://docs.rs/crate/cpufeatures/0.3.2/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/cpufeatures/0.3.2/source/LICENSE-MIT) |
| [crc32fast 1.5.6](https://docs.rs/crate/crc32fast/1.5.6/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/crc32fast/1.5.6/source/LICENSE-MIT) |
| [deranged 0.5.9](https://docs.rs/crate/deranged/0.5.9/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/deranged/0.5.9/source/LICENSE-MIT) |
| [fallible-iterator 0.3.0](https://docs.rs/crate/fallible-iterator/0.3.0/source/) | MIT/Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/fallible-iterator/0.3.0/source/LICENSE-MIT) |
| [fallible-streaming-iterator 0.1.9](https://docs.rs/crate/fallible-streaming-iterator/0.1.9/source/) | MIT/Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/fallible-streaming-iterator/0.1.9/source/LICENSE-MIT) |
| [find-msvc-tools 0.1.18](https://docs.rs/crate/find-msvc-tools/0.1.18/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/find-msvc-tools/0.1.18/source/LICENSE-MIT) |
| [flate2 1.1.11](https://docs.rs/crate/flate2/1.1.11/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/flate2/1.1.11/source/LICENSE-MIT) |
| [getrandom 0.2.17](https://docs.rs/crate/getrandom/0.2.17/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/getrandom/0.2.17/source/LICENSE-MIT) |
| [getrandom 0.4.4](https://docs.rs/crate/getrandom/0.4.4/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/getrandom/0.4.4/source/LICENSE-MIT) |
| [hyper-rustls 0.27.11](https://docs.rs/crate/hyper-rustls/0.27.11/source/) | Apache-2.0 OR ISC OR MIT | [LICENSE-MIT](https://docs.rs/crate/hyper-rustls/0.27.11/source/LICENSE-MIT) |
| [jiff 1.1.1](https://docs.rs/crate/jiff/1.1.1/source/) | Unlicense OR MIT | [LICENSE-MIT](https://docs.rs/crate/jiff/1.1.1/source/LICENSE-MIT) |
| [jiff-core 1.1.1](https://docs.rs/crate/jiff-core/1.1.1/source/) | Unlicense OR MIT | [LICENSE-MIT](https://docs.rs/crate/jiff-core/1.1.1/source/LICENSE-MIT) |
| [jiff-static 1.1.1](https://docs.rs/crate/jiff-static/1.1.1/source/) | Unlicense OR MIT | [LICENSE-MIT](https://docs.rs/crate/jiff-static/1.1.1/source/LICENSE-MIT) |
| [jiff-tzdb 1.0.0](https://docs.rs/crate/jiff-tzdb/1.0.0/source/) | Unlicense OR MIT | [LICENSE-MIT](https://docs.rs/crate/jiff-tzdb/1.0.0/source/LICENSE-MIT) |
| [libsqlite3-sys 0.41.0](https://docs.rs/crate/libsqlite3-sys/0.41.0/source/) | MIT | [LICENSE](https://docs.rs/crate/libsqlite3-sys/0.41.0/source/LICENSE) |
| [linux-raw-sys 0.12.1](https://docs.rs/crate/linux-raw-sys/0.12.1/source/) | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | [LICENSE-MIT](https://docs.rs/crate/linux-raw-sys/0.12.1/source/LICENSE-MIT) |
| [lru-slab 0.1.3](https://docs.rs/crate/lru-slab/0.1.3/source/) | MIT OR Apache-2.0 OR Zlib | [LICENSE-MIT](https://docs.rs/crate/lru-slab/0.1.3/source/LICENSE-MIT) |
| [num-conv 0.2.2](https://docs.rs/crate/num-conv/0.2.2/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/num-conv/0.2.2/source/LICENSE-MIT) |
| [once_cell 1.21.4](https://docs.rs/crate/once_cell/1.21.4/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/once_cell/1.21.4/source/LICENSE-MIT) |
| [openssl-probe 0.2.2](https://docs.rs/crate/openssl-probe/0.2.2/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/openssl-probe/0.2.2/source/LICENSE-MIT) |
| [pkg-config 0.3.34](https://docs.rs/crate/pkg-config/0.3.34/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/pkg-config/0.3.34/source/LICENSE-MIT) |
| [portable-atomic 1.15.0](https://docs.rs/crate/portable-atomic/1.15.0/source/) | Apache-2.0 OR MIT | [LICENSE-MIT](https://docs.rs/crate/portable-atomic/1.15.0/source/LICENSE-MIT) |
| [portable-atomic-util 0.2.8](https://docs.rs/crate/portable-atomic-util/0.2.8/source/) | Apache-2.0 OR MIT | [LICENSE-MIT](https://docs.rs/crate/portable-atomic-util/0.2.8/source/LICENSE-MIT) |
| [powerfmt 0.2.1](https://docs.rs/crate/powerfmt/0.2.1/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/powerfmt/0.2.1/source/LICENSE-MIT) |
| [quick-xml 0.43.0](https://docs.rs/crate/quick-xml/0.43.0/source/) | MIT | [LICENSE-MIT.md](https://docs.rs/crate/quick-xml/0.43.0/source/LICENSE-MIT.md) |
| [quinn 0.11.12](https://docs.rs/crate/quinn/0.11.12/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/quinn/0.11.12/source/LICENSE-MIT) |
| [quinn-proto 0.11.19](https://docs.rs/crate/quinn-proto/0.11.19/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/quinn-proto/0.11.19/source/LICENSE-MIT) |
| [quinn-udp 0.5.16](https://docs.rs/crate/quinn-udp/0.5.16/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/quinn-udp/0.5.16/source/LICENSE-MIT) |
| [r-efi 7.2.0](https://docs.rs/crate/r-efi/7.2.0/source/) | MIT OR Apache-2.0 OR LGPL-2.1-or-later | [AUTHORS](https://docs.rs/crate/r-efi/7.2.0/source/AUTHORS) |
| [rand 0.10.5](https://docs.rs/crate/rand/0.10.5/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/rand/0.10.5/source/LICENSE-MIT) |
| [rand_core 0.10.1](https://docs.rs/crate/rand_core/0.10.1/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/rand_core/0.10.1/source/LICENSE-MIT) |
| [rand_pcg 0.10.3](https://docs.rs/crate/rand_pcg/0.10.3/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/rand_pcg/0.10.3/source/LICENSE-MIT) |
| [ring 0.17.14](https://docs.rs/crate/ring/0.17.14/source/) | Apache-2.0 AND ISC | [LICENSE](https://docs.rs/crate/ring/0.17.14/source/LICENSE), [LICENSE-BoringSSL](https://docs.rs/crate/ring/0.17.14/source/LICENSE-BoringSSL), [LICENSE-other-bits](https://docs.rs/crate/ring/0.17.14/source/LICENSE-other-bits) |
| [rusqlite 0.44.0](https://docs.rs/crate/rusqlite/0.44.0/source/) | MIT | [LICENSE](https://docs.rs/crate/rusqlite/0.44.0/source/LICENSE) |
| [rustc-hash 2.1.5](https://docs.rs/crate/rustc-hash/2.1.5/source/) | Apache-2.0 OR MIT | [LICENSE-MIT](https://docs.rs/crate/rustc-hash/2.1.5/source/LICENSE-MIT) |
| [rustix 1.1.7](https://docs.rs/crate/rustix/1.1.7/source/) | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | [LICENSE-MIT](https://docs.rs/crate/rustix/1.1.7/source/LICENSE-MIT) |
| [rustls 0.23.49](https://docs.rs/crate/rustls/0.23.49/source/) | Apache-2.0 OR ISC OR MIT | [LICENSE-MIT](https://docs.rs/crate/rustls/0.23.49/source/LICENSE-MIT) |
| [rustls-native-certs 0.8.5](https://docs.rs/crate/rustls-native-certs/0.8.5/source/) | Apache-2.0 OR ISC OR MIT | [LICENSE-MIT](https://docs.rs/crate/rustls-native-certs/0.8.5/source/LICENSE-MIT) |
| [rustls-pki-types 1.16.0](https://docs.rs/crate/rustls-pki-types/1.16.0/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/rustls-pki-types/1.16.0/source/LICENSE-MIT) |
| [rustls-webpki 0.103.17](https://docs.rs/crate/rustls-webpki/0.103.17/source/) | ISC | [LICENSE](https://docs.rs/crate/rustls-webpki/0.103.17/source/LICENSE) |
| [schannel 0.1.31](https://docs.rs/crate/schannel/0.1.31/source/) | MIT | [LICENSE.md](https://docs.rs/crate/schannel/0.1.31/source/LICENSE.md) |
| [security-framework 3.7.0](https://docs.rs/crate/security-framework/3.7.0/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/security-framework/3.7.0/source/LICENSE-MIT) |
| [security-framework-sys 2.17.0](https://docs.rs/crate/security-framework-sys/2.17.0/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/security-framework-sys/2.17.0/source/LICENSE-MIT) |
| [shlex 2.0.1](https://docs.rs/crate/shlex/2.0.1/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/shlex/2.0.1/source/LICENSE-MIT) |
| [time 0.3.55](https://docs.rs/crate/time/0.3.55/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/time/0.3.55/source/LICENSE-MIT) |
| [time-core 0.1.9](https://docs.rs/crate/time-core/0.1.9/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/time-core/0.1.9/source/LICENSE-MIT) |
| [time-macros 0.2.32](https://docs.rs/crate/time-macros/0.2.32/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/time-macros/0.2.32/source/LICENSE-MIT) |
| [tinyvec 1.13.3](https://docs.rs/crate/tinyvec/1.13.3/source/) | Zlib OR Apache-2.0 OR MIT | [LICENSE-MIT.md](https://docs.rs/crate/tinyvec/1.13.3/source/LICENSE-MIT.md) |
| [tokio-rustls 0.26.6](https://docs.rs/crate/tokio-rustls/0.26.6/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/tokio-rustls/0.26.6/source/LICENSE-MIT) |
| [typed-path 0.13.0](https://docs.rs/crate/typed-path/0.13.0/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/typed-path/0.13.0/source/LICENSE-MIT) |
| [untrusted 0.9.0](https://docs.rs/crate/untrusted/0.9.0/source/) | ISC | [LICENSE.txt](https://docs.rs/crate/untrusted/0.9.0/source/LICENSE.txt) |
| [vcpkg 0.2.15](https://docs.rs/crate/vcpkg/0.2.15/source/) | MIT/Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/vcpkg/0.2.15/source/LICENSE-MIT) |
| [web-time 1.1.0](https://docs.rs/crate/web-time/1.1.0/source/) | MIT OR Apache-2.0 | [LICENSE-MIT](https://docs.rs/crate/web-time/1.1.0/source/LICENSE-MIT) |
| [webpki-roots 1.0.12](https://docs.rs/crate/webpki-roots/1.0.12/source/) | CDLA-Permissive-2.0 | [LICENSE](https://docs.rs/crate/webpki-roots/1.0.12/source/LICENSE) |
| [windows-sys 0.52.0](https://docs.rs/crate/windows-sys/0.52.0/source/) | MIT OR Apache-2.0 | [license-mit](https://docs.rs/crate/windows-sys/0.52.0/source/license-mit) |
| [windows-targets 0.52.6](https://docs.rs/crate/windows-targets/0.52.6/source/) | MIT OR Apache-2.0 | [license-mit](https://docs.rs/crate/windows-targets/0.52.6/source/license-mit) |
| [windows_aarch64_gnullvm 0.52.6](https://docs.rs/crate/windows_aarch64_gnullvm/0.52.6/source/) | MIT OR Apache-2.0 | [license-mit](https://docs.rs/crate/windows_aarch64_gnullvm/0.52.6/source/license-mit) |
| [windows_aarch64_msvc 0.52.6](https://docs.rs/crate/windows_aarch64_msvc/0.52.6/source/) | MIT OR Apache-2.0 | [license-mit](https://docs.rs/crate/windows_aarch64_msvc/0.52.6/source/license-mit) |
| [windows_i686_gnu 0.52.6](https://docs.rs/crate/windows_i686_gnu/0.52.6/source/) | MIT OR Apache-2.0 | [license-mit](https://docs.rs/crate/windows_i686_gnu/0.52.6/source/license-mit) |
| [windows_i686_gnullvm 0.52.6](https://docs.rs/crate/windows_i686_gnullvm/0.52.6/source/) | MIT OR Apache-2.0 | [license-mit](https://docs.rs/crate/windows_i686_gnullvm/0.52.6/source/license-mit) |
| [windows_i686_msvc 0.52.6](https://docs.rs/crate/windows_i686_msvc/0.52.6/source/) | MIT OR Apache-2.0 | [license-mit](https://docs.rs/crate/windows_i686_msvc/0.52.6/source/license-mit) |
| [windows_x86_64_gnu 0.52.6](https://docs.rs/crate/windows_x86_64_gnu/0.52.6/source/) | MIT OR Apache-2.0 | [license-mit](https://docs.rs/crate/windows_x86_64_gnu/0.52.6/source/license-mit) |
| [windows_x86_64_gnullvm 0.52.6](https://docs.rs/crate/windows_x86_64_gnullvm/0.52.6/source/) | MIT OR Apache-2.0 | [license-mit](https://docs.rs/crate/windows_x86_64_gnullvm/0.52.6/source/license-mit) |
| [windows_x86_64_msvc 0.52.6](https://docs.rs/crate/windows_x86_64_msvc/0.52.6/source/) | MIT OR Apache-2.0 | [license-mit](https://docs.rs/crate/windows_x86_64_msvc/0.52.6/source/license-mit) |
| [zeroize 1.9.2](https://docs.rs/crate/zeroize/1.9.2/source/) | Apache-2.0 OR MIT | [LICENSE-MIT](https://docs.rs/crate/zeroize/1.9.2/source/LICENSE-MIT) |
| [zeroize_derive 1.5.0](https://docs.rs/crate/zeroize_derive/1.5.0/source/) | Apache-2.0 OR MIT | [LICENSE-MIT](https://docs.rs/crate/zeroize_derive/1.5.0/source/LICENSE-MIT) |
| [zip 9.10.1](https://docs.rs/crate/zip/9.10.1/source/) | MIT | [LICENSE](https://docs.rs/crate/zip/9.10.1/source/LICENSE) |
| [zlib-rs 0.6.10](https://docs.rs/crate/zlib-rs/0.6.10/source/) | Zlib | [LICENSE](https://docs.rs/crate/zlib-rs/0.6.10/source/LICENSE) |
