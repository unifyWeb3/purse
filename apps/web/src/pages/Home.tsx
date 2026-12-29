import { PageHead } from "../components/PageHead";
import { useTitle } from "../components/ui";

export default function HomePage() {
  useTitle("Home");
  return <PageHead title="Home" line="The prizes you made in this browser, and what they wait for." />;
}
