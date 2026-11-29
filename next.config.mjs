/** @type {import('next').NextConfig} */
const nextConfig = {
  // Lets a phone on the same Wi-Fi open `npm run dev` at this PC's address.
  // Development only — has no effect on the live site.
  allowedDevOrigins: ["192.168.50.44"],
};

export default nextConfig;
