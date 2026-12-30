// Copyright (c) 2026 FRC 1425 Error Code Xero
// http://github.com/errorcodexero
//
// Use of this source code is governed by an MIT-style
// license that can be found in the LICENSE file at
// the root directory of this project.

package frc.robot.subsystems;

import edu.wpi.first.networktables.NetworkTable;
import edu.wpi.first.networktables.NetworkTableInstance;
import edu.wpi.first.networktables.StringPublisher;
import edu.wpi.first.networktables.StringSubscriber;
import edu.wpi.first.networktables.StringArrayPublisher;
import frc.robot.subsystems.Recorder.Recorder;
import java.util.List;

/** NetworkTables 4.1 interface for the Motor Tester Electron application. */
public class MotorTesterNetworkTables {
  public static final String TABLE = "/MotorTester";

  private final StringSubscriber command;
  private final StringSubscriber motorName;
  private final StringPublisher status;
  private final StringPublisher error;
  private final StringArrayPublisher csvRows;
  private String lastCommand = "";

  public MotorTesterNetworkTables() {
    NetworkTable table = NetworkTableInstance.getDefault().getTable(TABLE);
    command = table.getStringTopic("Command").subscribe("");
    motorName = table.getStringTopic("MotorName").subscribe("");
    status = table.getStringTopic("Status").publish();
    error = table.getStringTopic("Error").publish();
    csvRows = table.getStringArrayTopic("CsvRows").publish();
    status.set("idle");
    error.set("");
    csvRows.set(new String[] {});
  }

  public boolean hasStartCommand() {
    String current = command.get();
    if ("start".equalsIgnoreCase(current) && !"start".equalsIgnoreCase(lastCommand)) {
      lastCommand = "start";
      return true;
    }
    if (!"start".equalsIgnoreCase(current)) {
      lastCommand = "";
    }
    return false;
  }

  public String getMotorName() {
    return motorName.get();
  }

  public void setRunning() {
    error.set("");
    status.set("running");
  }

  public void setComplete(Recorder recorder) {
    List<String> lines = recorder.getCsvLines();
    csvRows.set(lines.toArray(String[]::new));
    error.set("");
    status.set("complete");
  }

  public void setError(String description) {
    error.set(description == null ? "Unknown motor test error" : description);
    status.set("error");
  }

  public void setIdle() {
    error.set("");
    status.set("idle");
  }
}
