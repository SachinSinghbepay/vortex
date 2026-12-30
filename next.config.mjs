/** @type {import('next').NextConfig} */
const nextConfig = {
  turbopack: {
    // Pin the root to this folder; the parent folder's lockfile is otherwise picked up
    root: import.meta.dirname,
  },
}

export default nextConfig
