import { mock } from "jest";
import { anthropic_client } from "@anthropic-ai/sdk";
import { image_diff } from "jest-image-snapshot";
import { it } from "bun:test";

export const fixture = { mock, anthropic_client, image_diff, it };
