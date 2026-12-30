// Copyright (c) 2026 FRC 1425 Error Code Xero
// http://github.com/errorcodexero
//
// Use of this source code is governed by an MIT-style
// license that can be found in the LICENSE file at
// the root directory of this project.

package frc.robot.commands;

import edu.wpi.first.wpilibj.DriverStation;
import edu.wpi.first.wpilibj2.command.InstantCommand;
import frc.robot.subsystems.Recorder.Recorder;
import java.io.IOException;
import java.nio.file.Path;
import java.util.function.Consumer;

/** Stores the recorder's data points to a CSV file. */
public class StoreDataCommand extends InstantCommand {
  public StoreDataCommand(String motorName, Recorder recorder) {
    this(motorName, recorder, null, null);
  }

  public StoreDataCommand(
      String motorName,
      Recorder recorder,
      Runnable onSuccess,
      Consumer<String> onError) {
    super(
        () -> {
          try {
            recorder.storeUniqueData(Path.of("."), motorName);
            if (onSuccess != null) {
              onSuccess.run();
            }
          } catch (IOException e) {
            DriverStation.reportError(
                "Failed to store recorded data for " + motorName + ": " + e.getMessage(), false);
            if (onError != null) {
              onError.accept(e.getMessage());
            }
          }
        },
        recorder);
  }

  @Override
  public boolean runsWhenDisabled() {
    return true;
  }
}
