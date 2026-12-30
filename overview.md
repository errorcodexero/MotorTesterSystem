### Motor Tester

The motor tester consists of three parts.  

- Motor Testing code running on the robo rio
- Data storage and analysis on the xeroconnect web site
- An electron application controlling the complete process and communicating with ...
  - The robo rio code via wpilib network tables V4
  - The xeroconnect through a set of REST APIs (www.xeroconnect.org)


Basic requirements
- There is a network tables state variable for communicating the state of the system from the electron app to the robo rio code
- There is a network tables state variable for communicating the state of the robo rio motor test to the electron app
- Motor Tester code is deployed, this will be handled like robot code is normally deployed, and not part of this program
- There are two basic operation: new motor and test motor
- For new motor, the sequence is ...
  - The electron application is started and the user logs in with their xeroconnect username and password
  - The 'New Motor' button is pressed in the electron application.
  - The electron application queries xeroconnect for a new motor number.
  - The motor number is engraved on the side of the motor.

- For test motor, the sequence is ...
  - Motor is installed in the motor tester hardware harness
  - The electron application is started and the user logs in with their xeroconnect username and password
  - Motor Tester code is run in autonomous mode, note nothing happens yet
  - The start test button is pressed in the electron application.
  - The electron app communicates through the network tables for the motor test program on the robo rio to begin
  - The motor test program runs and when complete it updates its status to the electron app indicating it is complete.
  - If an error occurs running the motor the status back to the electron app is and error with the error description
  - If an error does not occurs, the results are returned as CSV data in a network table string[] variable.
  - The electron app sends the data from the motor test to xeroconnect tagged with the motor name and the time/date when the test was run.

  The xeroconnect source code is at C:/cygwin64/home/butch/src/1425/xerosite and can be used for reference.  Do not change the code for this site. Do produce a document called APIs.md that describes the APIs that need to be added to the xeroconnectd site.
