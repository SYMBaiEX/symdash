export const DESKTOP_RELEASE = {
  mac: {
    version: "0.2.0",
    url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.2.0/symdash-0.2.0-mac-universal-installer-V7u8kEDa44hOra1AguFpftUrzCdjTk.dmg",
    size: "189 MB",
    sha256:
      "3bf3d8bed1773e91febe10e31c34820fc647bf71b9629b9f404d538787feece5",
  },
  windows: {
    version: "0.2.0",
    url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.2.0/symdash-0.2.0-win.exe",
    size: "182 MB",
    sha256:
      "1fb3612df3fc66da7921d82da6a29a3a8c8fbfa176abe2625eef5bec56ffe076",
    storeUrl: "https://apps.microsoft.com/detail/9NTLCD8WQM56",
    storeId: "9NTLCD8WQM56",
    storePackages: {
      x64: {
        url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.2.0/symdash-0.2.0-win-x64.appx",
        sha256:
          "a786f7c81f374b363a2800b33c781e0552f65f82ae042ec26cb618ae9cd3f1e5",
      },
      arm64: {
        url: "https://xneloputehxgj10y.public.blob.vercel-storage.com/downloads/v0.2.0/symdash-0.2.0-win-arm64.appx",
        sha256:
          "a5338c75f469d0fe0f9858ad52982fe8952b27416e9e8a0ddcac2b625e058c6f",
      },
    },
  },
} as const;
