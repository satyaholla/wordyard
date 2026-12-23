declare module "*.txt" {
  const text: string;
  export default text;
}
interface Env {
  /** Set only by `npm run dev`. Enables signing in with just a name. */
  DEV_LOGIN?: string;
}
