import 'package:aiwarroom/main.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('app entry widget can be constructed', () {
    expect(const WarRoom(), isA<WarRoom>());
  });
}
