export const DESKTOP_RELEASE = {
  mac: {
    version: "0.4.1",
    url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.4.1/symdash-0.4.1-mac-universal.dmg",
    size: "190 MB",
    sha256:
      "d482e18a71deee8632baa0fa2b4079ca4d6ae6a061e52469de4f5a988979d913",
  },
  windows: {
    version: "0.4.1",
    url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/updates/symdash-0.4.1-win.exe",
    size: "182 MB",
    sha256:
      "86a3edc8bdd4fa1806576ff7962f3f214a82b010fd481ae139ca102209a2b9c1",
    storeUrl: "https://apps.microsoft.com/detail/9NTLCD8WQM56",
    storeId: "9NTLCD8WQM56",
    storePackages: {
      x64: {
        url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.4.1/symdash-0.4.1-win-x64.appx",
        sha256:
          "5a20fc3b518bacbb219443672707354a4ef7ad52dc28ebf3b4f68bef68b22642",
      },
      arm64: {
        url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.4.1/symdash-0.4.1-win-arm64.appx",
        sha256:
          "992932b4094ad7914610420deaf245aeccbcbcaab5526c3a311afc192a33be5d",
      },
    },
  },
} as const;
