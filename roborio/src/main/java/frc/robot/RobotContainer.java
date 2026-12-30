// Copyright (c) 2026 FRC 1425 Error Code Xero
// http://github.com/errorcodexero
//
// Use of this source code is governed by an MIT-style
// license that can be found in the LICENSE file at
// the root directory of this project.

package frc.robot;

import static edu.wpi.first.units.Units.Seconds;
import static edu.wpi.first.units.Units.Volts;

import edu.wpi.first.wpilibj.DriverStation;
import edu.wpi.first.wpilibj.Relay;
import edu.wpi.first.wpilibj2.command.Command;
import edu.wpi.first.wpilibj2.command.CommandScheduler;
import edu.wpi.first.wpilibj2.command.Commands;
import edu.wpi.first.wpilibj2.command.SequentialCommandGroup;
import frc.robot.commands.StoreDataCommand;
import frc.robot.commands.VoltageDataPointCommand;
import frc.robot.subsystems.Monitor.Monitor;
import frc.robot.subsystems.MotorTesterNetworkTables;
import frc.robot.subsystems.MotorUnderTest.Motor;
import frc.robot.subsystems.MotorUnderTest.MotorIOHardware;
import frc.robot.subsystems.Recorder.Recorder;
import java.util.function.Function;

public class RobotContainer {
  private Motor motor;
  private Monitor monitor;
  private final MotorIOHardware motorIO;
  private Recorder recorder = new Recorder();
  private final MotorTesterNetworkTables motorTesterNetworkTables = new MotorTesterNetworkTables();
  private Command activeTest;

  private final double EndVoltageRangeUnloaded = 12.0;
  private final double EndVoltageRangeLoaded = 7.0;
  private final double VoltageStep = 1.0;

  public RobotContainer() {
    motorIO = new MotorIOHardware();
    motor = new Motor(motorIO);
    monitor = new Monitor(motorIO::getSimRotorVelocityRadPerSec);
  }

  public void periodic() {
    motorTesterNetworkTables.updateRobotState();
    if (!DriverStation.isAutonomousEnabled()) {
      cancelActiveTest();
    }
    String requestId = motorTesterNetworkTables.takeStartRequestId();
    if (!requestId.isEmpty()) {
      if (!DriverStation.isAutonomousEnabled()) {
        motorTesterNetworkTables.setError("Robot code must be enabled in autonomous mode");
        return;
      }
      if (activeTest != null && activeTest.isScheduled()) {
        DriverStation.reportWarning("A motor test is already running", false);
        return;
      }
      Command command =
          createNamedTest(
              motorTesterNetworkTables.getMotorName(),
              name -> createAutonomousCommand(name, requestId));
      if (command == null) {
        motorTesterNetworkTables.setError("Enter a valid motor name");
      } else {
        motorTesterNetworkTables.setRunning();
        activeTest =
            command.finallyDo(
                interrupted -> {
                  if (interrupted) {
                    motor.io.stop();
                    motor.relay.set(Relay.Value.kOff);
                    motorTesterNetworkTables.setError("Motor test interrupted");
                  }
                });
        CommandScheduler.getInstance().schedule(activeTest);
      }
    }
  }

  public void cancelActiveTest() {
    if (activeTest != null && activeTest.isScheduled()) {
      activeTest.cancel();
    }
    activeTest = null;
  }

  static Command createNamedTest(String input, Function<String, Command> testFactory) {
    String name = input.strip();
    if (!Recorder.isValidMotorName(name)) {
      DriverStation.reportWarning("Motor test skipped: enter a valid motor name.", false);
      return null;
    }
    return testFactory.apply(name);
  }

  private Command createAutonomousCommand(String motorName, String requestId) {
    SequentialCommandGroup seq = new SequentialCommandGroup();

    seq.addCommands(
        Commands.runOnce(
            () -> {
              motorIO.resetSimulationVariation();
              monitor.resetSimulationVariation();
            }));
    seq.addCommands(Commands.runOnce(recorder::clear, recorder));
    seq.addCommands(motor.setLoad(false));
    int totalSteps = stepCount(EndVoltageRangeUnloaded) + stepCount(EndVoltageRangeLoaded);
    addVoltageDataPoints(seq, EndVoltageRangeUnloaded, false, 0, totalSteps);

    seq.addCommands(motor.setLoad(true));
    addVoltageDataPoints(
        seq, EndVoltageRangeLoaded, true, stepCount(EndVoltageRangeUnloaded), totalSteps);

    seq.addCommands(motor.setLoad(false));
    seq.addCommands(
        new StoreDataCommand(
            motorName,
            recorder,
            () -> motorTesterNetworkTables.setComplete(requestId, recorder),
            motorTesterNetworkTables::setError));

    return seq;
  }

  private int stepCount(double end) {
    return (int) Math.floor(end / VoltageStep) + 1;
  }

  private void addVoltageDataPoints(
      SequentialCommandGroup seq, double end, boolean loaded, int stepsBefore, int totalSteps) {
    for (int i = 0; i < stepCount(end); i++) {
      double volts = i * VoltageStep;
      int percent = 100 * (stepsBefore + i) / totalSteps;
      seq.addCommands(
          Commands.runOnce(() -> motorTesterNetworkTables.setProgress(volts, loaded, percent)),
          new VoltageDataPointCommand(
              Volts.of(volts), Seconds.of(3), Seconds.of(3), motor, monitor, recorder));
    }
  }
}
