# The C++ reference

`html-book-20250209.tar.xz` is an offline copy of [cppreference.com](https://en.cppreference.com/) from 9 February 2025. A contest can open it to its participants while it runs.

- **Source:** <https://github.com/PeterFeicht/cppreference-doc/releases/download/v20250209/html-book-20250209.tar.xz>, a release that cppreference's own [archive page](https://en.cppreference.com/Cppreference:Archives) links to. The file is unchanged.
- **SHA-256:** `ac50671a1f52d7f0ab0911d14450eb35e8c2f812edd0e426b2cd1e3d9db91d6f`
- **Licence:** © cppreference.com and its contributors, under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) and the [GFDL](https://www.gnu.org/licenses/fdl.html), unlike the rest of this repository.

## Unpacking

`scripts/unpack-cppreference.ts` checks the archive and stores its pages, styles and images compressed in `dist/`, which git ignores. It strips every script, and the "Run this code" buttons that need one. It also names the licence on the last line of each page.

The web image's build and `pnpm dev` run it. It needs `tar` and `xz`. It does nothing when `dist/` is complete, so delete `dist/` after you change the script.

## Replacing the book

1. Put the new archive here.
2. Delete the old one.
3. Change its name and checksum in `scripts/unpack-cppreference.ts`, and in this file.
4. Change the year in `contest_cpp_reference_hint`, in both files of `messages/`.
5. Run `pnpm --filter @yato/web cppreference:unpack`. It stops at a page that it cannot clean, and at a file type that `app/lib/cpp-reference-types.ts` does not list.
