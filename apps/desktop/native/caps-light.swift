import Foundation
import IOKit.hidsystem

// Blinks the Caps Lock light of the built-in keyboard, without turning Caps Lock on.
// Based on pi-caps-blink (MIT, see PI-CAPS-BLINK-LICENSE).
//
// macOS documents neither this function nor the HIDCapsLockLED property. A passive
// client can set keyboard properties and can't read keystrokes.
@_silgen_name("IOHIDEventSystemClientCreateWithType")
private func createPassiveClient(
    _ allocator: CFAllocator?, _ type: UInt32, _ attributes: CFDictionary?
) -> IOHIDEventSystemClient?

private enum Light: String {
    case on = "On"
    case off = "Off"
    case system = "Auto"
}

private let passiveClient: UInt32 = 2
private let genericDesktopPage: UInt32 = 0x01
private let keyboardUsage: UInt32 = 0x06
private let client = createPassiveClient(kCFAllocatorDefault, passiveClient, nil)

private func isBuiltInKeyboard(_ service: IOHIDServiceClient) -> Bool {
    guard IOHIDServiceClientConformsTo(service, genericDesktopPage, keyboardUsage) != 0 else {
        return false
    }
    let builtIn = IOHIDServiceClientCopyProperty(service, "Built-In" as CFString) as? NSNumber
    return builtIn?.boolValue == true
}

@discardableResult
private func set(_ light: Light) -> Bool {
    guard let client, let services = IOHIDEventSystemClientCopyServices(client) else { return false }
    var accepted = false
    for index in 0..<CFArrayGetCount(services) {
        guard let raw = CFArrayGetValueAtIndex(services, index) else { continue }
        let service = unsafeBitCast(raw, to: IOHIDServiceClient.self)
        guard isBuiltInKeyboard(service) else { continue }
        if IOHIDServiceClientSetProperty(
            service, "HIDCapsLockLED" as CFString, light.rawValue as NSString)
        {
            accepted = true
        }
    }
    return accepted
}

private func finish() -> Never {
    set(.system)
    exit(0)
}

private let pattern: [(light: Light, seconds: Double)] = [
    (.on, 0.2), (.off, 0.2), (.on, 0.2), (.off, 1.8),
]

private func blink(step: Int = 0) {
    let (light, seconds) = pattern[step % pattern.count]
    set(light)
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { blink(step: step + 1) }
}

guard #available(macOS 26, *), set(.system) else {
    FileHandle.standardError.write(Data("This Mac's Caps Lock light can't be controlled.\n".utf8))
    exit(1)
}

private let durations = ["check": 0, "test": 4.8, "blink": 300]

guard let duration = durations[CommandLine.arguments.dropFirst().first ?? ""] else {
    FileHandle.standardError.write(Data("Usage: caps-light check|test|blink\n".utf8))
    exit(2)
}

if duration == 0 { finish() }

private let signals = [SIGINT, SIGTERM, SIGHUP].map { number in
    signal(number, SIG_IGN)
    let source = DispatchSource.makeSignalSource(signal: number, queue: .main)
    source.setEventHandler { finish() }
    source.resume()
    return source
}

FileHandle.standardInput.readabilityHandler = { input in
    if input.availableData.isEmpty { DispatchQueue.main.async { finish() } }
}

DispatchQueue.main.asyncAfter(deadline: .now() + duration) { finish() }
blink()
dispatchMain()
