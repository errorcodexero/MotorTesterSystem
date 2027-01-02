# Motor Tester

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.3.2.

## XeroConnect server URL

The Electron app uses the deployed service at `https://www.xeroconnect.org`.
To test against a local server, change `XEROCONNECT_URL` in `electron/main.ts`
to `http://127.0.0.1:3000` and rebuild.

Requests use Electron's `net.fetch` because `www.xeroconnect.org` does not send
its intermediate certificate, which Node's `fetch` rejects.

## Versions

The app version is `version` in `package.json`; Electron packaging and the
installer build use it. It is independent of the supported NetworkTables
protocol version shown in the window title.

## NetworkTables connection

Use **File > Connect to Simulator** for `127.0.0.1`, or **File > Connect to
Robot** for `172.22.11.2`. The connection status appears in the app.
Choosing an option starts a
connection attempt and the app retries if the target is unavailable, including
after the robot code restarts. The app does not reconnect on its own after the
app itself is restarted; choose a File menu option again. While connected, the
app re-reads the status every 3 seconds.

In AdvantageScope the status is available as `/MotorTester/Status` (live) and
`/AdvantageKit/RealOutputs/MotorTester/Status` (also recorded in logs).
The roboRIO publishes `/MotorTester/Status` as `disabled`, `teleop`,
`autonomous`, `running`, or `complete`. Test mode is treated as disabled.
Start Test requires a connection and either `autonomous` or `complete`.
The app publishes `start:<unique request ID>` to `/MotorTester/Command` and
accepts `/MotorTester/Result` only when its first string matches that request. A
matching result confirms completion even if a later state overtakes `complete`
in transit; the remaining strings are the CSV rows, which the app uploads.
`/MotorTester/CsvRows` also contains the CSV rows without the request ID.
While a test runs, `/MotorTester/Progress` holds the voltage step and load state,
for example `3.0 V, load`, and `/MotorTester/Percent` holds the percentage of
voltage steps completed. The app displays both with a progress bar.

## Deploy robot code

Choose **File > Deploy Robot Code** while connected to the roboRIO. The
installed app uses `roborio.jar` beside `motor-tester.exe`; in development it
uses `roborio/build/libs/roborio.jar`. It copies the JAR and updates the
roboRIO's normal and debug startup commands. Restart the robot program to run it.

OpenSSH `scp` and `ssh` must be available on PATH. The app uses the `lvuser`
account without an interactive password, accepts a previously unknown SSH host
key on first connection, and rejects changed keys. The roboRIO must already have
the WPILib JRE and native libraries needed by this robot project; this action
does not install them.

## Debugging in VS Code

Open either the `mt` or `app` folder in VS Code and select **Motor Tester:
Electron main and renderer** from Run and Debug. F5 builds both processes with source maps, then
launches Electron and attaches to the renderer. The individual main and
renderer configurations are also available; start the main configuration
before attaching the renderer. Install the app dependencies first with
`npm install` in `app`.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
