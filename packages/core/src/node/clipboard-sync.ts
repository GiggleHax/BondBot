/**
 * Runs inside the computer while a person has control. The screen server's own clipboard
 * handling only reaches the X cut buffer, which browsers and editors ignore, so this links the
 * cut buffer with the CLIPBOARD selection: what the person pastes becomes pasteable, and what
 * is copied on the computer is sent to the person's screen.
 */
export const CLIPBOARD_SYNC_PROGRAM = `import ctypes, subprocess, sys

LIMIT = 200_000
x11 = ctypes.CDLL("libX11.so.6")
xfixes = ctypes.CDLL("libXfixes.so.3")
x11.XOpenDisplay.restype = ctypes.c_void_p
x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
x11.XDefaultRootWindow.restype = x11.XInternAtom.restype = ctypes.c_ulong
x11.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
x11.XInternAtom.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
x11.XSelectInput.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_long]
x11.XNextEvent.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
x11.XFetchBytes.restype = ctypes.c_void_p
x11.XFetchBytes.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_int)]
x11.XStoreBytes.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
x11.XFree.argtypes = [ctypes.c_void_p]
x11.XFlush.argtypes = [ctypes.c_void_p]
xfixes.XFixesQueryExtension.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]
xfixes.XFixesSelectSelectionInput.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong]

PROPERTY_NOTIFY, PROPERTY_CHANGE_MASK, SET_OWNER_MASK = 28, 1 << 22, 1

class PropertyEvent(ctypes.Structure):
    _fields_ = [("type", ctypes.c_int), ("serial", ctypes.c_ulong), ("send_event", ctypes.c_int),
                ("display", ctypes.c_void_p), ("window", ctypes.c_ulong), ("atom", ctypes.c_ulong)]

class Event(ctypes.Union):
    _fields_ = [("type", ctypes.c_int), ("property", PropertyEvent), ("pad", ctypes.c_long * 24)]

name = sys.argv[1]
display = x11.XOpenDisplay(name.encode())
if not display:
    sys.exit("no display")
root = x11.XDefaultRootWindow(display)
clipboard = x11.XInternAtom(display, b"CLIPBOARD", 0)
cut_buffer = x11.XInternAtom(display, b"CUT_BUFFER0", 0)
event_base, error_base = ctypes.c_int(), ctypes.c_int()
if not xfixes.XFixesQueryExtension(display, ctypes.byref(event_base), ctypes.byref(error_base)):
    sys.exit("no XFixes")
x11.XSelectInput(display, root, PROPERTY_CHANGE_MASK)
xfixes.XFixesSelectSelectionInput(display, root, clipboard, SET_OWNER_MASK)
x11.XFlush(display)

def read_cut_buffer():
    size = ctypes.c_int()
    pointer = x11.XFetchBytes(display, ctypes.byref(size))
    if not pointer:
        return b""
    data = ctypes.string_at(pointer, size.value)
    x11.XFree(pointer)
    return data

def xclip(*args, data=None):
    command = ["xclip", "-display", name, "-selection", "clipboard", "-t", "UTF8_STRING", *args]
    # Setting leaves a background owner behind that would hold a captured pipe open.
    output = subprocess.DEVNULL if data is not None else subprocess.PIPE
    try:
        return subprocess.run(command, input=data, stdout=output, stderr=subprocess.DEVNULL, timeout=2).stdout
    except (OSError, subprocess.TimeoutExpired):
        return b""

# The text both sides already hold, so that passing it across does not send it back.
shared = read_cut_buffer()
event = Event()
while True:
    x11.XNextEvent(display, ctypes.byref(event))
    if event.type == PROPERTY_NOTIFY and event.property.atom == cut_buffer:
        data = read_cut_buffer()
        if data and data != shared and len(data) <= LIMIT:
            shared = data
            try:
                data.decode("utf-8")
            except UnicodeDecodeError:
                data = data.decode("latin-1").encode("utf-8")
            xclip("-i", data=data)
    elif event.type == event_base.value:
        data = xclip("-o") or b""
        if data and data != shared and len(data) <= LIMIT:
            shared = data
            x11.XStoreBytes(display, data, len(data))
            x11.XFlush(display)
`;
