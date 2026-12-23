/**
 * What New task reads: the repositories of its factory, from the answer the frame already has
 * (`/api/overview`). The page asks for nothing by itself.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import {
  type Ask,
  type OverviewAnswer,
  overviewAnswer,
} from "../../data/reads.ts";

const Factories = z.object({
  factories: z.array(
    z.object({
      id: z.string(),
      // Absent where the server does not know, or is of a version that does not say.
      repositories: z.array(z.string()).optional(),
    }),
  ),
});

/** The repositories of `factory`; none where the server names none, or does not list the factory. */
export const repositoriesQuery = (ask: Ask, factory: string) =>
  queryOptions({
    ...overviewAnswer(ask),
    select: (answer: OverviewAnswer): readonly string[] =>
      Factories.parse(answer).factories.find(({ id }) => id === factory)
        ?.repositories ?? [],
  });
