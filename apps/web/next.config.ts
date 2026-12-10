import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname, '../..'),
  transpilePackages: [
    '@mtlg/mcpui-protocol',
    '@mtlg/mcpui-sdk',
    '@mtlg/mcpui-compiler',
    '@mtlg/mcpui-host-bridge',
    '@mtlg/mcpui-examples',
  ],
};

export default nextConfig;
