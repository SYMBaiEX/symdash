export const DESKTOP_RELEASE = {
  mac: {
    version: "0.4.2",
    url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.4.2/symdash-0.4.2-mac-universal.dmg",
    size: "190 MB",
    sha256:
      "ccf91806650c397a7cb112ebd4ba21507d25f5e94bbb87815fe56dbca5bea719",
  },
  windows: {
    version: "0.4.2",
    url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/updates/symdash-0.4.2-win.exe",
    size: "182 MB",
    sha256:
      "77ec3ce45262485a07d138f3c8dcfa542d0068f2eb501cfc94af43c37a20a66c",
    storeUrl: "https://apps.microsoft.com/detail/9NTLCD8WQM56",
    storeId: "9NTLCD8WQM56",
    storePackages: {
      x64: {
        url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.4.2/symdash-0.4.2-win-x64.appx",
        sha256:
          "c471a7229aed5f1d2bd15a9cd04b66b198e61d6ff3e58b6eab3020bd562352ea",
      },
      arm64: {
        url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.4.2/symdash-0.4.2-win-arm64.appx",
        sha256:
          "6488c6fb53419077cc34aac02607002055b142bf74d88c6ac18d47af238a2b0d",
      },
    },
  },
} as const;
