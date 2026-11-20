import { createFileRoute } from "@tanstack/react-router";
import { event } from "@/lib/tickets-data";
import { EventPage } from "@/components/event-page";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Oasis Live '27 Knebworth: Official Parking" },
      {
        name: "description",
        content: "Pre-book on-site parking and Park & Walk for Oasis at Knebworth Park, September 2027.",
      },
      { property: "og:title", content: "Oasis Live '27 Knebworth: Official Parking" },
      {
        property: "og:description",
        content: "Pre-book on-site parking and Park & Walk for Oasis at Knebworth Park, September 2027.",
      },
    ],
  }),
  component: Home,
});

function Home() {
  return <EventPage event={event} />;
}
