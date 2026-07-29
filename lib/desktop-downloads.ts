export const DESKTOP_RELEASE = {
  mac: {
    version: "0.3.0",
    url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.3.0/symdash-0.3.0-mac-universal.dmg",
    size: "190 MB",
    sha256:
      "6374df07114515e1fc8257c01ed5a03540fe4ae86561e262a9a9eede8862d184",
  },
  windows: {
    version: "0.3.0",
    url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/updates/symdash-0.3.0-win.exe",
    size: "182 MB",
    sha256:
      "1dee80ef22737cb2f51fad1d522812662a7124e132a95070db96b826ccbfd66f",
    storeUrl: "https://apps.microsoft.com/detail/9NTLCD8WQM56",
    storeId: "9NTLCD8WQM56",
    storePackages: {
      x64: {
        url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.3.0/symdash-0.3.0-win-x64.appx",
        sha256:
          "a2d0c5791093e53fb129d3bbdc8551df033cc8f5fb1bb37c4e263f90867f31fe",
      },
      arm64: {
        url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.3.0/symdash-0.3.0-win-arm64.appx",
        sha256:
          "2149ed58e39e475397a549232c84290500b6a72cc317a3fe899be9dca0ea7ced",
      },
    },
  },
} as const;
