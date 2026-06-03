I want a GUI application that will work on Windows.

Goal:
To create an STL file of a hex-based diorama of BattleTech-inspired terrain. The diorama is for display only, not for playing games [a different scale than in-game].

The application:
 - Should allow the user to create or load a project.
 - A project should have:
    - name
    - size: x,y representing the number of hexes on each axis [default: 5,5]
    - hex width: the size of a single hex in mm, default 8mm [distance between parallel walls]
    - hex height: default 5.5mm
    - plate minimum thickness: default 5mm
 - The application should allow the user to:
  - Load / save a project
  - Export an STL file of a diorama
  - Edit terrain
  - Visualise terrain in 3D [allow zoom, rotate, etc.]
 - Terrain starting point:
  - New terrain of size x,y is a plate of hexes with the thickness defined in "plate minimum thickness"
 - Terrain editing:
    - New terrain should start with all hexes at "level" 0, "plate is flat"
    - Level cannot be smaller than zero
    - Left-clicking adds "1" to the level
    - Right-clicking removes "1" from the level
    - The amount a hex sticks out from the plate is "level" times "hex height"
 - Exported STL:
  - Should have all dimensions easy to parse by 3D printing programs, like PrusaSlicer
 - The visualisation:
  - Exploring the 3D space should be easy, similar to programs like PrusaSlicer
