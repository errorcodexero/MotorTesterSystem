// Copyright (c) 2026 FRC 1425 Error Code Xero
// http://github.com/errorcodexero
//
// Use of this source code is governed by an MIT-style
// license that can be found in the LICENSE file at
// the root directory of this project.

package frc.robot.subsystems;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import edu.wpi.first.hal.HAL;
import edu.wpi.first.networktables.NetworkTableInstance;
import edu.wpi.first.wpilibj.simulation.DriverStationSim;
import edu.wpi.first.wpilibj2.command.CommandScheduler;
import frc.robot.subsystems.Recorder.Recorder;
import java.util.Map;
import org.junit.jupiter.api.Test;

class MotorTesterNetworkTablesTest {
  @Test
  void publishesDriverStationStateAndCorrelatedCompletedResults() {
    assertTrue(HAL.initialize(500, 0));
    DriverStationSim.resetData();
    DriverStationSim.setDsAttached(true);
    DriverStationSim.notifyNewData();
    try (NetworkTableInstance instance = NetworkTableInstance.create()) {
      var table = new MotorTesterNetworkTables(instance);
      var status = instance.getStringTopic("/MotorTester/Status").subscribe("missing");
      var csv = instance.getStringArrayTopic("/MotorTester/CsvRows").subscribe(new String[] {});
      var result = instance.getStringArrayTopic("/MotorTester/Result").subscribe(new String[] {});
      var command = instance.getStringTopic("/MotorTester/Command").publish();
      var progress = instance.getStringTopic("/MotorTester/Progress").subscribe("missing");
      Recorder recorder = new Recorder();
      try {
        assertEquals("disabled", status.get());
        assertEquals(
            "1.0",
            instance.getStringTopic("/MotorTester/ProtocolVersion").subscribe("missing").get());
        command.set("start:request-1");
        assertEquals("request-1", table.takeStartRequestId());
        assertEquals("", table.takeStartRequestId());
        command.set("start:request-2");
        assertEquals("request-2", table.takeStartRequestId());
        DriverStationSim.setEnabled(true);
        DriverStationSim.setAutonomous(false);
        DriverStationSim.notifyNewData();
        table.updateRobotState();
        assertEquals("teleop", status.get());
        DriverStationSim.setAutonomous(true);
        DriverStationSim.notifyNewData();
        table.updateRobotState();
        assertEquals("autonomous", status.get());
        table.setRunning();
        table.updateRobotState();
        assertEquals("running", status.get());
        var percent = instance.getIntegerTopic("/MotorTester/Percent").subscribe(-1);
        table.setProgress(3, false, 14);
        assertEquals("3.0 V, no load", progress.get());
        table.setProgress(7, true, 95);
        assertEquals("7.0 V, load", progress.get());
        assertEquals(95, percent.get());
        recorder.addDataPoint(Map.of("voltage", 3.0));
        table.setComplete("request-1", recorder);
        assertEquals("", progress.get());
        assertEquals(0, percent.get());
        percent.close();
        table.updateRobotState();
        assertEquals("complete", status.get());
        assertArrayEquals(new String[] {"voltage", "3.0"}, csv.get());
        assertArrayEquals(new String[] {"request-1", "voltage", "3.0"}, result.get());
        DriverStationSim.setEnabled(false);
        DriverStationSim.notifyNewData();
        table.updateRobotState();
        assertEquals("disabled", status.get());
        DriverStationSim.setEnabled(true);
        DriverStationSim.notifyNewData();
        table.updateRobotState();
        assertEquals("autonomous", status.get());
        DriverStationSim.setTest(true);
        DriverStationSim.setAutonomous(false);
        DriverStationSim.notifyNewData();
        table.updateRobotState();
        assertEquals("disabled", status.get());
      } finally {
        CommandScheduler.getInstance().unregisterSubsystem(recorder);
        status.close();
        progress.close();
        csv.close();
        result.close();
        command.close();
      }
    } finally {
      DriverStationSim.resetData();
      DriverStationSim.notifyNewData();
    }
  }
}
