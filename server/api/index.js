// Vercel serverless function: бүх /api/* хүсэлтийг NestJS рүү (vercel.json rewrites). `npm run build`-ийн дараах dist-ийг ашиглана.
export { default } from '../dist/serverless.js'
