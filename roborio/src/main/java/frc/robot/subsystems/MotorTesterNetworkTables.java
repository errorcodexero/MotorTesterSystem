// Copyright (c) 2026 FRC 1425 Error Code Xero
// http://github.com/errorcodexero
//
// Use of this source code is governed by an MIT-style
// license that can be found in the LICENSE file at
// the root directory of this project.

package frc.robot.subsystems;

import edu.wpi.first.networktables.IntegerPublisher;
import edu.wpi.first.networktables.NetworkTable;
import edu.wpi.first.networktables.NetworkTableInstance;
import edu.wpi.first.networktables.StringArrayPublisher;
import edu.wpi.first.networktables.StringPublisher;
import edu.wpi.first.networktables.StringSubscriber;
import edu.wpi.first.wpilibj.DriverStation;
import frc.robot.subsystems.Recorder.Recorder;
import java.util.List;
import java.util.Locale;
import org.littletonrobotics.junction.Logger;

/** NetworkTables 4.1 interface for the Motor Tester Electron application. */
public class MotorTesterNetworkTables {
  public static final String TABLE = "/MotorTester";

  /** Protocol version shared with the Electron app; bump the major for incompatible changes. */
  public static final String PROTOCOL_VERSION = "1.0";

  private final StringSubscriber command;
  private final StringSubscriber motorName;
  private final StringPublisher protocolVersion;
  private final StringPublisher status;
  private final StringPublisher error;
  private final StringPublisher progress;
  private final IntegerPublisher percent;
  private final StringArrayPublisher csvRows;
  private final StringArrayPublisher result;
  private String currentState = "disabled";
  private String lastCommand = "";
  private String currentProgress = "";
  private int currentPercent = 0;

  public MotorTesterNetworkTables() {
    this(NetworkTableInstance.getDefault());
  }

  MotorTesterNetworkTables(NetworkTableInstance instance) {
    NetworkTable table = instance.getTable(TABLE);
    command = table.getStringTopic("Command").subscribe("");
    motorName = table.getStringTopic("MotorName").subscribe("");
    status = table.getStringTopic("Status").publish();
    error = table.getStringTopic("Error").publish();
    progress = table.getStringTopic("Progress").publish();
    percent = table.getIntegerTopic("Percent").publish();
    csvRows = table.getStringArrayTopic("CsvRows").publish();
    result = table.getStringArrayTopic("Result").publish();
    protocolVersion = table.getStringTopic("ProtocolVersion").publish();
    protocolVersion.set(PROTOCOL_VERSION);
    status.set(currentState);
    error.set("");
    progress.set(currentProgress);
    percent.set(currentPercent);
    csvRows.set(new String[] {});
  }

  private String driverStationState() {
    if (DriverStation.isAutonomousEnabled()) return "autonomous";
    if (DriverStation.isTeleopEnabled()) return "teleop";
    return "disabled";
  }

  private void setState(String state) {
    if (!state.equals(currentState)) {
      currentState = state;
      status.set(state);
    }
  }

  public void updateRobotState() {
    String mode = driverStationState();
    if (!mode.equals("autonomous")
        || (!currentState.equals("running") && !currentState.equals("complete"))) {
      setState(mode);
    }
    // Recorded by AdvantageKit so AdvantageScope shows it both live and in log files.
    Logger.recordOutput("MotorTester/Status", currentState);
    Logger.recordOutput("MotorTester/Progress", currentProgress);
    Logger.recordOutput("MotorTester/Percent", currentPercent);
  }

  /** Describes the voltage step being measured and how much of the test is already done. */
  public void setProgress(double volts, boolean loaded, int percentComplete) {
    publishProgress(
        String.format(Locale.ROOT, "%.1f V, %s", volts, loaded ? "load" : "no load"),
        percentComplete);
  }

  private void publishProgress(String message, int percentComplete) {
    currentProgress = message;
    currentPercent = percentComplete;
    progress.set(message);
    percent.set(percentComplete);
  }

  public String takeStartRequestId() {
    String current = command.get();
    if (current.equals(lastCommand)) return "";
    lastCommand = current;
    return current.startsWith("start:") ? current.substring("start:".length()).strip() : "";
  }

  public String getMotorName() {
    return motorName.get();
  }

  public void setRunning() {
    publishProgress("", 0);
    error.set("");
    csvRows.set(new String[] {});
    setState("running");
  }

  public void setComplete(String completedRequestId, Recorder recorder) {
    List<String> lines = recorder.getCsvLines();
    csvRows.set(lines.toArray(String[]::new));
    String[] payload = new String[lines.size() + 1];
    payload[0] = completedRequestId;
    for (int i = 0; i < lines.size(); i++) {
      payload[i + 1] = lines.get(i);
    }
    error.set("");
    publishProgress("", 0);
    setState("complete");
    result.set(payload);
  }

  public void setError(String description) {
    publishProgress("", 0);
    error.set(description == null ? "Unknown motor test error" : description);
    setState(driverStationState());
  }
}
