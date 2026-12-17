import CoreBluetooth
import WebKit

final class Radio: NSObject, WKScriptMessageHandler, CBCentralManagerDelegate, CBPeripheralDelegate, CBPeripheralManagerDelegate {
    weak var web: WKWebView?
    private let frame = CBUUID(string: "8239f5fc-965e-427f-a4c5-194f8061ce77")
    private var service: CBUUID?
    private var central: CBCentralManager?
    private var host: CBPeripheralManager?
    private var remote: CBPeripheral?
    private var client: CBCentral?
    private var outgoing: CBMutableCharacteristic?
    private var incoming: CBCharacteristic?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
              let info = message.body as? [String:String], let value = info["value"] else { return }
        switch info["cmd"] {
        case "stop": stop()
        case "send":
            guard let data = Data(base64Encoded: value), (data.count == 20 || data.count == 89) else { return }
            if let remote, let incoming, remote.canSendWriteWithoutResponse, data.count <= remote.maximumWriteValueLength(for: .withoutResponse) {
                remote.writeValue(data, for: incoming, type: .withoutResponse)
            } else if let host, let outgoing, let client, data.count <= client.maximumUpdateValueLength {
                host.updateValue(data, for: outgoing, onSubscribedCentrals: [client])
            }
        case "host", "join":
            guard value.range(of: "^[0-9]{6}$", options: .regularExpression) != nil else { return }
            stop()
            service = CBUUID(string: "ac" + value + "-33fb-45fc-9fc9-321da7a69d54")
            if info["cmd"] == "host" {
                host = CBPeripheralManager(delegate: self, queue: .main)
            } else {
                central = CBCentralManager(delegate: self, queue: .main)
            }
        default: break
        }
    }

    private func emit(_ event: String, _ data: Data = Data()) {
        web?.evaluateJavaScript("window.onRadio('" + event + "','" + data.base64EncodedString() + "')")
    }

    func stop() {
        host?.delegate = nil
        central?.delegate = nil
        remote?.delegate = nil
        if host?.state == .poweredOn {
            host?.stopAdvertising()
            host?.removeAllServices()
        }
        if central?.state == .poweredOn {
            central?.stopScan()
            if let remote { central?.cancelPeripheralConnection(remote) }
        }
        remote = nil
        client = nil
        host = nil
        central = nil
        outgoing = nil
        incoming = nil
        service = nil
    }

    func peripheralManagerDidUpdateState(_ manager: CBPeripheralManager) {
        guard manager === host, let service else { return }
        if manager.state == .unknown || manager.state == .resetting { return }
        guard manager.state == .poweredOn else { emit("error"); return }
        let room = CBMutableService(type: service, primary: true)
        let characteristic = CBMutableCharacteristic(type: frame, properties: [.notify, .writeWithoutResponse], value: nil, permissions: [.writeable])
        outgoing = characteristic
        room.characteristics = [characteristic]
        manager.add(room)
    }
    func peripheralManager(_ manager: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        guard manager === host else { return }
        guard error == nil else { emit("error"); return }
        manager.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [service.uuid]])
    }
    func peripheralManagerDidStartAdvertising(_ manager: CBPeripheralManager, error: Error?) {
        if manager === host && error != nil { emit("error") }
    }
    func peripheralManager(_ manager: CBPeripheralManager, central: CBCentral, didSubscribeTo characteristic: CBCharacteristic) {
        guard manager === host, client == nil, characteristic.uuid == frame else { return }
        client = central
        manager.stopAdvertising()
        emit("ready")
    }
    func peripheralManager(_ manager: CBPeripheralManager, central: CBCentral, didUnsubscribeFrom characteristic: CBCharacteristic) {
        if manager === host && client == central { emit("error") }
    }
    func peripheralManager(_ manager: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
        guard manager === host else { return }
        for request in requests where request.central == client && request.characteristic.uuid == frame {
            if let data = request.value, (data.count == 20 || data.count == 89) { emit("data", data) }
        }
    }
    func centralManagerDidUpdateState(_ manager: CBCentralManager) {
        guard manager === central, let service else { return }
        if manager.state == .unknown || manager.state == .resetting { return }
        guard manager.state == .poweredOn else { emit("error"); return }
        manager.scanForPeripherals(withServices: [service])
    }
    func centralManager(_ manager: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String:Any], rssi RSSI: NSNumber) {
        guard manager === central, remote == nil else { return }
        manager.stopScan()
        remote = peripheral
        peripheral.delegate = self
        manager.connect(peripheral)
    }
    func centralManager(_ manager: CBCentralManager, didConnect peripheral: CBPeripheral) {
        if peripheral === remote, let service { peripheral.discoverServices([service]) }
    }
    func centralManager(_ manager: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        if peripheral === remote { emit("error") }
    }
    func centralManager(_ manager: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        if peripheral === remote { emit("error") }
    }
    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard peripheral === remote else { return }
        guard let found = peripheral.services?.first(where: { $0.uuid == service }) else { emit("error"); return }
        peripheral.discoverCharacteristics([frame], for: found)
    }
    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard peripheral === remote else { return }
        guard let found = service.characteristics?.first(where: { $0.uuid == frame }) else { emit("error"); return }
        incoming = found
        peripheral.setNotifyValue(true, for: found)
    }
    func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        if peripheral === remote { emit(characteristic.isNotifying ? "ready" : "error") }
    }
    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        if peripheral === remote, characteristic.uuid == frame, let data = characteristic.value, (data.count == 20 || data.count == 89) {
            emit("data", data)
        }
    }
}

