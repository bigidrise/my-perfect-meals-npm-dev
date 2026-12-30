/**
 * Must be the FIRST import of every application entry point, so it runs before
 * any module that opens a database connection or starts a service.
 */
import dotenv from "dotenv";
import { developmentRefusalMessage, isDevelopmentProject } from "./developmentEnvironmentGate";

// Judge the values the application will actually use. Other projects are untouched.
if (isDevelopmentProject(process.env)) dotenv.config({ quiet: true });

const refusal = developmentRefusalMessage(process.env);
if (refusal) {
  console.error(refusal);
  process.exit(1);
}
