export const DESKTOP_RELEASE = {
  mac: {
    version: "0.4.0",
    url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.4.0/symdash-0.4.0-mac-universal.dmg",
    size: "190 MB",
    sha256:
      "73dcbdd89576903e1e5a775ebace97a6b80b5fc575d3440f4134eb3e0a88caf7",
  },
  windows: {
    version: "0.4.0",
    url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/updates/symdash-0.4.0-win.exe",
    size: "182 MB",
    sha256:
      "bd69bd2a6a52ae2d8b68596ec3922e6be1ea6ef026867acd87777f3213240344",
    storeUrl: "https://apps.microsoft.com/detail/9NTLCD8WQM56",
    storeId: "9NTLCD8WQM56",
    storePackages: {
      x64: {
        url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.4.0/symdash-0.4.0-win-x64.appx",
        sha256:
          "482ea1d8cb423796e7d4a030d18440af6062ad3ea20357fc2d522530e93ab258",
      },
      arm64: {
        url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.4.0/symdash-0.4.0-win-arm64.appx",
        sha256:
          "5467ecec66124a4054b0a71bfb440533020876b439ede68c24644e0757c4fd24",
      },
    },
  },
} as const;
