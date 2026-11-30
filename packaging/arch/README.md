# Arch Linux package (AUR: `marketmyna-bin`)

`PKGBUILD` repackages the release AppImage (`MarketMyna-x86_64.AppImage`):
it is unpacked into `/opt/marketmyna` (no FUSE needed), with a `marketmyna`
command and a menu entry. The AppImage brings its own Python, so system
Python upgrades never break it. Data stays in `~/.marketmyna`.

## Install from this folder (before or without the AUR)

    git clone https://github.com/pryndor/MarketMyna.git
    cd MarketMyna/packaging/arch
    makepkg -si

Then run `marketmyna` (or open MarketMyna from the app menu).

## Publishing a new version to the AUR (maintainer)

Needs an AUR account with your SSH key (https://aur.archlinux.org/account).

1. Wait for the GitHub release `vX.Y.Z` (the Publish workflow attaches the
   AppImage and `SHA256SUMS`).
2. In this folder: set `pkgver=X.Y.Z`, `pkgrel=1`, then
   `updpkgsums && makepkg --printsrcinfo > .SRCINFO && makepkg -si` to test.
3. First time only:
   `git clone ssh://aur@aur.archlinux.org/marketmyna-bin.git ~/aur/marketmyna-bin`
4. Copy `PKGBUILD` and `.SRCINFO` into `~/aur/marketmyna-bin`, then
   `git add PKGBUILD .SRCINFO && git commit -m "Update to X.Y.Z" && git push`.

Users then update with their AUR helper, e.g. `yay -Syu marketmyna-bin`.
